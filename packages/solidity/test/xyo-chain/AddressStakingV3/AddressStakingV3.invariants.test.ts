import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/types'
import { expect } from 'chai'

import type { AddressStakingV3, BridgeableToken } from '../../../typechain-types/index.js'
import {
  deployTestERC20, expectCountersMatchStakes, expectStakeEventInvariant, getAllStakes, getStakeEvents, getTxStakeEvents,
  NETWORK_STAKING_ADDRESS, xyo,
} from '../helpers/index.js'
import { ethers } from '../helpers/network.js'

const MAX_STAKERS = 3
// long enough that pending stakes are often still inside their window when a slot is contested
const MIN_WITHDRAWAL_BLOCKS = 30n
const MIN_STAKE = xyo(12)
const STEPS = 150

// small deterministic PRNG, so a failing seed replays exactly
const mulberry32 = (seed: number) => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D_2B_79_F5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

interface ModelStake {
  amount: bigint
  id: bigint
  removeBlock: bigint
  staked: string
  staker: string
  withdrawBlock: bigint
}

type AddPlan = { displaced?: bigint; slots: bigint[] } | 'too low'

/**
 * Reference model of AddressStakingV3.
 * Slot sets mirror OpenZeppelin EnumerableSet ordering (swap-and-pop removal),
 * so the lowest-stake tie-break can be predicted exactly.
 */
class StakingModel {
  slashed = 0n
  readonly slots = new Map<string, bigint[]>()
  readonly stakedAddresses: string[] = []
  readonly stakes: ModelStake[] = []
  readonly wallets = new Map<string, bigint>()

  static removeFromSet(values: bigint[], id: bigint) {
    const index = values.indexOf(id)
    if (index === -1) return
    const last = values.pop() as bigint
    if (index < values.length) values[index] = last
  }

  active(staked?: string) {
    return this.stakes.filter(s => s.removeBlock === 0n && s.withdrawBlock === 0n && (staked === undefined || s.staked === staked))
      .reduce((sum, s) => sum + s.amount, 0n)
  }

  commitAdd(staker: string, staked: string, amount: bigint, block: bigint, plan: Exclude<AddPlan, 'too low'>): bigint {
    const slots = plan.slots
    if (plan.displaced !== undefined) {
      StakingModel.removeFromSet(slots, plan.displaced)
      const displaced = this.stakes[Number(plan.displaced)]
      if (displaced.removeBlock === 0n) displaced.removeBlock = block
      displaced.withdrawBlock = block
      this.credit(displaced.staker, displaced.amount)
    }
    const id = BigInt(this.stakes.length)
    this.stakes.push({
      amount, id, removeBlock: 0n, staked, staker, withdrawBlock: 0n,
    })
    slots.push(id)
    this.slots.set(staked, slots)
    this.credit(staker, -amount)
    if (!this.stakedAddresses.includes(staked)) this.stakedAddresses.push(staked)
    return id
  }

  credit(staker: string, amount: bigint) {
    this.wallets.set(staker, (this.wallets.get(staker) ?? 0n) + amount)
  }

  isWithdrawable(stake: ModelStake, block: bigint) {
    return stake.removeBlock !== 0n && stake.withdrawBlock === 0n && block >= stake.removeBlock + MIN_WITHDRAWAL_BLOCKS
  }

  pending(staked: string) {
    return this.stakes.filter(s => s.removeBlock !== 0n && s.withdrawBlock === 0n && s.staked === staked)
      .reduce((sum, s) => sum + s.amount, 0n)
  }

  planAdd(staked: string, amount: bigint, block: bigint): AddPlan {
    let slots = [...(this.slots.get(staked) ?? [])]
    if (slots.length < MAX_STAKERS || staked === NETWORK_STAKING_ADDRESS) return { slots }
    slots = this.pruned(staked, block)
    if (slots.length < MAX_STAKERS) return { slots }
    let lowest = slots[0]
    for (const id of slots) {
      if (this.stakes[Number(id)].amount < this.stakes[Number(lowest)].amount) lowest = id
    }
    if (this.stakes[Number(lowest)].amount >= amount) return 'too low'
    return { displaced: lowest, slots }
  }

  // mirrors _removeWithdrawableStakes on a copy of the slot set
  pruned(staked: string, block: bigint): bigint[] {
    const slots = [...(this.slots.get(staked) ?? [])]
    // iterate a snapshot, since removeFromSet reorders the set
    const snapshot = [...slots]
    for (const id of snapshot) {
      const stake = this.stakes[Number(id)]
      if (this.isWithdrawable(stake, block) || stake.withdrawBlock !== 0n) StakingModel.removeFromSet(slots, id)
    }
    return slots
  }

  /** returns the total slashed, or undefined if the contract will revert */
  slash(staked: string, requested: bigint, block: bigint): bigint | undefined {
    const slots = this.pruned(staked, block)
    if (slots.length === 0) return undefined
    const atRisk = slots.reduce((sum, id) => sum + this.stakes[Number(id)].amount, 0n)
    if (atRisk === 0n) return undefined
    const amount = atRisk < requested ? atRisk : requested
    const ratio = (amount * 100_000n) / atRisk
    let total = 0n
    for (const id of slots) {
      const stake = this.stakes[Number(id)]
      const slashed = (stake.amount * ratio) / 100_000n
      stake.amount -= slashed
      total += slashed
    }
    this.slots.set(staked, slots)
    this.slashed += total
    return total
  }
}

interface RunContext {
  model: StakingModel
  producers: string[]
  stakers: HardhatEthersSigner[]
  staking: AddressStakingV3
  token: BridgeableToken
}

const nextBlock = async () => BigInt(await ethers.provider.getBlockNumber() + 1)

const expectModelMatchesChain = async ({
  model, producers, stakers, staking, token,
}: RunContext) => {
  const chainStakes = await getAllStakes(staking)
  expect(chainStakes.length, 'stake count').to.equal(model.stakes.length)
  for (const [i, expected] of model.stakes.entries()) {
    const actual = chainStakes[i]
    expect([actual.staker, actual.staked, actual.amount, actual.removeBlock, actual.withdrawBlock], `stake ${i}`)
      .to.deep.equal([expected.staker, expected.staked, expected.amount, expected.removeBlock, expected.withdrawBlock])
  }
  for (const producer of producers) {
    const slots = model.slots.get(producer) ?? []
    expect(await staking.getStakeCountForAddress(producer), `slot count ${producer}`).to.equal(slots.length)
    for (const [slot, id] of slots.entries()) {
      expect(await staking.getAccountStakeBySlot(producer, slot), `slot ${slot} of ${producer}`).to.equal(model.stakes[Number(id)].amount)
    }
  }
  for (const staker of stakers) {
    expect(await token.balanceOf(staker), `wallet ${staker.address}`).to.equal(model.wallets.get(staker.address) ?? 0n)
  }
  expect(await staking.slashed(), 'slashed()').to.equal(model.slashed)
  expect([...await staking.getStakedAddresses()], 'getStakedAddresses()').to.deep.equal(model.stakedAddresses)
  const withMinStake = producers.filter(p => model.active(p) >= MIN_STAKE).sort()
  expect([...await staking.stakedAddressesWithMinStake()].sort(), 'stakedAddressesWithMinStake()').to.deep.equal(withMinStake)
  await expectCountersMatchStakes(staking, token, producers, stakers.map(s => s.address))
}

const pick = <T>(rand: () => number, items: T[]): T => items[Math.floor(rand() * items.length)]

const stepAdd = async (ctx: RunContext, rand: () => number) => {
  const {
    model, staking, token,
  } = ctx
  const staker = pick(rand, ctx.stakers)
  const staked = rand() < 0.15 ? NETWORK_STAKING_ADDRESS : pick(rand, ctx.producers.slice(1))
  const amount = xyo(1 + Math.floor(rand() * 12))
  await token.mint(staker, amount)
  await token.connect(staker).approve(staking, amount)
  model.credit(staker.address, amount)

  const block = await nextBlock()
  const plan = model.planAdd(staked, amount, block)
  if (plan === 'too low') {
    await expect(staking.connect(staker).addStake(staked, amount)).to.be.revertedWith('Stake amount too low')
    return
  }
  const displaced = plan.displaced === undefined ? undefined : { ...model.stakes[Number(plan.displaced)] }
  const tx = await staking.connect(staker).addStake(staked, amount)
  const id = model.commitAdd(staker.address, staked, amount, block, plan)

  const expected: [string, bigint][] = []
  if (displaced !== undefined) {
    if (displaced.removeBlock === 0n) expected.push(['StakeRemoved', displaced.id])
    expected.push(['StakeWithdrawn', displaced.id])
  }
  expected.push(['StakeAdded', id])
  const events = await getTxStakeEvents(staking, tx)
  expect(events.map(e => [e.name, e.id]), 'addStake events').to.deep.equal(expected)
}

const signerFor = (ctx: RunContext, address: string) => ctx.stakers.find(s => s.address === address) as HardhatEthersSigner

const stepRemove = async (ctx: RunContext, rand: () => number) => {
  const { model, staking } = ctx
  const active = model.stakes.filter(s => s.removeBlock === 0n && s.withdrawBlock === 0n)
  const inactive = model.stakes.filter(s => s.removeBlock !== 0n)
  const signer = (address: string) => signerFor(ctx, address)
  // now and then, try to remove a stake that is already pending or withdrawn
  if (inactive.length > 0 && rand() < 0.2) {
    const stake = pick(rand, inactive)
    await expect(staking.connect(signer(stake.staker)).removeStake(stake.id)).to.be.revertedWith('Staking: not removable')
    return
  }
  if (active.length === 0) return
  // half the time, remove the lowest stake of a full capped address: the next larger stake there displaces a pending stake
  const lowestOfFull = ctx.producers.slice(1)
    .map(p => (model.slots.get(p) ?? []).map(id => model.stakes[Number(id)]))
    .filter(slotStakes => slotStakes.length >= MAX_STAKERS)
    .map(slotStakes => slotStakes.reduce((low, s) => (s.amount < low.amount ? s : low)))
    .filter(s => s.removeBlock === 0n && s.withdrawBlock === 0n)
  const stake = lowestOfFull.length > 0 && rand() < 0.5 ? pick(rand, lowestOfFull) : pick(rand, active)
  const block = await nextBlock()
  await staking.connect(signer(stake.staker)).removeStake(stake.id)
  stake.removeBlock = block
}

const stepWithdraw = async (ctx: RunContext, rand: () => number) => {
  const { model, staking } = ctx
  const block = await nextBlock()
  const pending = model.stakes.filter(s => s.removeBlock !== 0n && s.withdrawBlock === 0n)
  const signer = (address: string) => signerFor(ctx, address)
  const ready = pending.filter(s => model.isWithdrawable(s, block))
  const early = pending.filter(s => !model.isWithdrawable(s, block))
  if (early.length > 0 && (ready.length === 0 || rand() < 0.2)) {
    const stake = pick(rand, early)
    await expect(staking.connect(signer(stake.staker)).withdrawStake(stake.id)).to.be.revertedWith('Staking: not withdrawable')
    return
  }
  if (ready.length === 0) return
  const stake = pick(rand, ready)
  await staking.connect(signer(stake.staker)).withdrawStake(stake.id)
  stake.withdrawBlock = block
  model.credit(stake.staker, stake.amount)
}

const stepSlash = async (ctx: RunContext, rand: () => number) => {
  const { model, staking } = ctx
  const staked = pick(rand, ctx.producers.slice(1))
  const atRisk = model.active(staked) + model.pending(staked)
  if (atRisk === 0n) return
  // up to half of what is at risk
  const requested = (atRisk * BigInt(1 + Math.floor(rand() * 50))) / 100n
  const block = await nextBlock()
  const snapshot = model.stakes.map(s => s.amount)
  const total = model.slash(staked, requested, block)
  if (total === undefined) {
    await expect(staking.slashStake(staked, requested)).to.be.revertedWith('Staking: no stakes to slash')
    for (const [i, amount] of snapshot.entries()) model.stakes[i].amount = amount
    return
  }
  await expect(staking.slashStake(staked, requested)).to.emit(staking, 'StakeSlashed').withArgs(staked, total)
}

const drain = async (ctx: RunContext) => {
  const { model, staking } = ctx
  const signer = (address: string) => signerFor(ctx, address)
  for (const stake of model.stakes.filter(s => s.removeBlock === 0n && s.withdrawBlock === 0n)) {
    stake.removeBlock = await nextBlock()
    await staking.connect(signer(stake.staker)).removeStake(stake.id)
  }
  await ethers.provider.send('hardhat_mine', [ethers.toBeHex(MIN_WITHDRAWAL_BLOCKS)])
  for (const stake of model.stakes.filter(s => s.withdrawBlock === 0n)) {
    stake.withdrawBlock = await nextBlock()
    await staking.connect(signer(stake.staker)).withdrawStake(stake.id)
    model.credit(stake.staker, stake.amount)
  }
}

const runSequence = async (seed: number, withSlashing: boolean) => {
  const [owner, ...signers] = await ethers.getSigners()
  const producers = [NETWORK_STAKING_ADDRESS, ...signers.slice(0, 3).map(s => s.address)]
  const stakers = signers.slice(3, 8)
  const { token } = await deployTestERC20()
  const staking = await (await ethers.getContractFactory('AddressStakingV3', owner)).deploy(
    MIN_WITHDRAWAL_BLOCKS,
    await token.getAddress(),
    MAX_STAKERS,
    NETWORK_STAKING_ADDRESS,
    MIN_STAKE,
  )
  const ctx: RunContext = {
    model: new StakingModel(), producers, stakers, staking, token,
  }
  const rand = mulberry32(seed)

  for (let step = 0; step < STEPS; step++) {
    const roll = rand()
    if (roll < 0.45) await stepAdd(ctx, rand)
    else if (roll < 0.65) await stepRemove(ctx, rand)
    else if (roll < 0.8) await stepWithdraw(ctx, rand)
    else if (roll < 0.9) await ethers.provider.send('hardhat_mine', [ethers.toBeHex(1 + Math.floor(rand() * Number(MIN_WITHDRAWAL_BLOCKS)))])
    else if (withSlashing) await stepSlash(ctx, rand)
    await expectModelMatchesChain(ctx)
  }

  const events = await getStakeEvents(staking)
  const displacements = events.filter((e, i) => e.name === 'StakeWithdrawn' && events[i + 1]?.name === 'StakeAdded' && events[i + 1].blockNumber === e.blockNumber)
  const pendingDisplacements = displacements.filter(e => events.some(r => r.name === 'StakeRemoved' && r.id === e.id && r.blockNumber < e.blockNumber))
  // the sequence must actually exercise both displacement paths
  expect(displacements.length, 'displacements').to.be.greaterThan(pendingDisplacements.length)
  expect(pendingDisplacements.length, 'displacements of pending stakes').to.be.greaterThan(0)

  if (!withSlashing) {
    // off-chain folds subtract every StakeRemoved from every StakeAdded, per staked address
    for (const producer of producers) {
      const folded = events.filter(e => e.staked === producer)
        .reduce((sum, e) => (e.name === 'StakeAdded' ? sum + e.amount : e.name === 'StakeRemoved' ? sum - e.amount : sum), 0n)
      expect(await staking.activeByAddressStaked(producer), `event fold for ${producer}`).to.equal(folded)
    }
  }
  await expectStakeEventInvariant(staking)

  // every stake can still leave: nothing is locked and every counter returns to zero
  await drain(ctx)
  await expectModelMatchesChain(ctx)
  expect(await staking.active()).to.equal(0n)
  expect(await staking.pending()).to.equal(0n)
  expect(await token.balanceOf(staking)).to.equal(0n)
  await expectStakeEventInvariant(staking)
}

describe('AddressStakingV3 invariants', () => {
  for (const seed of [1, 2, 3]) {
    it(`random add/remove/withdraw/displace sequence (seed ${seed}) keeps counters equal to the stakes`, async () => {
      await runSequence(seed, false)
    }).timeout(300_000)
  }
  for (const seed of [4, 5]) {
    it(`random sequence with slashing (seed ${seed}) keeps counters equal to the stakes`, async () => {
      await runSequence(seed, true)
    }).timeout(300_000)
  }
})
