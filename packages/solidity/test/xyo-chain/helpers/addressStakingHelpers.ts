import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/types'
import { expect } from 'chai'
import type {
  BaseContract, ContractTransactionResponse, Log,
} from 'ethers'

import type {
  AddressStakingV2, AddressStakingV3, BridgeableToken, StakedXyoChainV2, StakedXyoChainV3,
} from '../../../typechain-types/index.js'
import { ethers } from './network.js'

/** Any contract exposing the AddressStaking ABI (V2 and V3 share it) */
export type AddressStakingContract = AddressStakingV2 | AddressStakingV3 | StakedXyoChainV2 | StakedXyoChainV3

export const xyo = (amount: bigint | number): bigint => BigInt(amount) * 10n ** 18n

export type StakeEventName = 'StakeAdded' | 'StakeRemoved' | 'StakeWithdrawn'

const stakeEventNames = new Set<string>(['StakeAdded', 'StakeRemoved', 'StakeWithdrawn'])

export interface StakeEvent {
  amount: bigint
  blockNumber: number
  by: string
  id: bigint
  name: StakeEventName
  staked: string
}

const parseStakeEvents = (staking: BaseContract, logs: readonly Log[]): StakeEvent[] => {
  const events: StakeEvent[] = []
  for (const log of logs) {
    const parsed = staking.interface.parseLog(log)
    if (parsed === null || !stakeEventNames.has(parsed.name)) continue
    events.push({
      amount: parsed.args.amount as bigint,
      blockNumber: log.blockNumber,
      by: parsed.args.by as string,
      id: parsed.args.id as bigint,
      name: parsed.name as StakeEventName,
      staked: parsed.args.staked as string,
    })
  }
  return events
}

/** Every StakeAdded / StakeRemoved / StakeWithdrawn the contract has emitted, oldest first */
export const getStakeEvents = async (staking: BaseContract): Promise<StakeEvent[]> => {
  const address = await staking.getAddress()
  const logs = await ethers.provider.getLogs({
    address, fromBlock: 0, toBlock: 'latest',
  })
  return parseStakeEvents(staking, logs)
}

/** The stake events emitted by one transaction */
export const getTxStakeEvents = async (staking: BaseContract, tx: ContractTransactionResponse): Promise<StakeEvent[]> => {
  const receipt = await tx.wait()
  const address = await staking.getAddress()
  return parseStakeEvents(staking, (receipt?.logs ?? []).filter(log => log.address === address))
}

export interface StakeEventCounts {
  added: number
  removed: number
  withdrawn: number
}

export const countStakeEventsById = (events: StakeEvent[]): Map<bigint, StakeEventCounts> => {
  const counts = new Map<bigint, StakeEventCounts>()
  for (const event of events) {
    const entry = counts.get(event.id) ?? {
      added: 0, removed: 0, withdrawn: 0,
    }
    if (event.name === 'StakeAdded') entry.added++
    if (event.name === 'StakeRemoved') entry.removed++
    if (event.name === 'StakeWithdrawn') entry.withdrawn++
    counts.set(event.id, entry)
  }
  return counts
}

export interface StakeRecord {
  addBlock: bigint
  amount: bigint
  id: bigint
  removeBlock: bigint
  staked: string
  staker: string
  withdrawBlock: bigint
}

/** Reads every stake by id (ids run from 0 to the number of StakeAdded events) */
export const getAllStakes = async (staking: AddressStakingContract): Promise<StakeRecord[]> => {
  const added = (await getStakeEvents(staking)).filter(e => e.name === 'StakeAdded').length
  const stakes: StakeRecord[] = []
  for (let id = 0; id < added; id++) {
    const stake = await staking.getStakeById(id)
    stakes.push({
      addBlock: stake.addBlock,
      amount: stake.amount,
      id: stake.id,
      removeBlock: stake.removeBlock,
      staked: stake.staked,
      staker: stake.staker,
      withdrawBlock: stake.withdrawBlock,
    })
  }
  return stakes
}

export const isActiveStake = (stake: StakeRecord): boolean => stake.removeBlock === 0n && stake.withdrawBlock === 0n
export const isPendingStake = (stake: StakeRecord): boolean => stake.removeBlock !== 0n && stake.withdrawBlock === 0n
export const isWithdrawnStake = (stake: StakeRecord): boolean => stake.withdrawBlock !== 0n

export interface StakeTotals {
  active: bigint
  activeByStaked: Map<string, bigint>
  activeByStaker: Map<string, bigint>
  pending: bigint
  pendingByStaker: Map<string, bigint>
  withdrawn: bigint
  withdrawnByStaker: Map<string, bigint>
}

const addTo = (map: Map<string, bigint>, key: string, amount: bigint) => map.set(key, (map.get(key) ?? 0n) + amount)

/** Sums recomputed from the stake records themselves */
export const totalsFromStakes = (stakes: StakeRecord[]): StakeTotals => {
  const totals: StakeTotals = {
    active: 0n,
    activeByStaked: new Map(),
    activeByStaker: new Map(),
    pending: 0n,
    pendingByStaker: new Map(),
    withdrawn: 0n,
    withdrawnByStaker: new Map(),
  }
  for (const stake of stakes) {
    if (isActiveStake(stake)) {
      totals.active += stake.amount
      addTo(totals.activeByStaked, stake.staked, stake.amount)
      addTo(totals.activeByStaker, stake.staker, stake.amount)
    } else if (isPendingStake(stake)) {
      totals.pending += stake.amount
      addTo(totals.pendingByStaker, stake.staker, stake.amount)
    } else {
      totals.withdrawn += stake.amount
      addTo(totals.withdrawnByStaker, stake.staker, stake.amount)
    }
  }
  return totals
}

/**
 * Asserts that the contract's running counters equal sums recomputed from getStakeById,
 * and that the contract holds exactly the active plus pending stake in tokens.
 */
export const expectCountersMatchStakes = async (
  staking: AddressStakingContract,
  token: BridgeableToken,
  stakedAddresses: string[],
  stakers: string[],
): Promise<StakeTotals> => {
  const totals = totalsFromStakes(await getAllStakes(staking))
  expect(await staking.active(), 'active()').to.equal(totals.active)
  expect(await staking.pending(), 'pending()').to.equal(totals.pending)
  expect(await staking.withdrawn(), 'withdrawn()').to.equal(totals.withdrawn)
  for (const staked of stakedAddresses) {
    expect(await staking.activeByAddressStaked(staked), `activeByAddressStaked(${staked})`).to.equal(totals.activeByStaked.get(staked) ?? 0n)
  }
  for (const staker of stakers) {
    expect(await staking.activeByStaker(staker), `activeByStaker(${staker})`).to.equal(totals.activeByStaker.get(staker) ?? 0n)
    expect(await staking.pendingByStaker(staker), `pendingByStaker(${staker})`).to.equal(totals.pendingByStaker.get(staker) ?? 0n)
    expect(await staking.withdrawnByStaker(staker), `withdrawnByStaker(${staker})`).to.equal(totals.withdrawnByStaker.get(staker) ?? 0n)
  }
  expect(await token.balanceOf(staking), 'token balance').to.equal(totals.active + totals.pending)
  return totals
}

/** Exactly one StakeAdded, at most one StakeRemoved and at most one StakeWithdrawn per stake id, matching the stake's state */
export const expectStakeEventInvariant = async (staking: AddressStakingContract): Promise<void> => {
  const stakes = await getAllStakes(staking)
  const counts = countStakeEventsById(await getStakeEvents(staking))
  expect(counts.size, 'ids with events').to.equal(stakes.length)
  for (const stake of stakes) {
    const count = counts.get(stake.id)
    expect(count?.added, `StakeAdded count for ${stake.id}`).to.equal(1)
    expect(count?.removed, `StakeRemoved count for ${stake.id}`).to.equal(stake.removeBlock === 0n ? 0 : 1)
    expect(count?.withdrawn, `StakeWithdrawn count for ${stake.id}`).to.equal(stake.withdrawBlock === 0n ? 0 : 1)
  }
}

/** Fill `staked` with one stake per amount, each from the matching staker */
export const addStakes = async (
  staking: AddressStakingContract,
  token: BridgeableToken,
  staked: string,
  positions: { amount: bigint; staker: HardhatEthersSigner }[],
): Promise<void> => {
  for (const { amount, staker } of positions) {
    await token.mint(staker, amount)
    await token.connect(staker).approve(await staking.getAddress(), amount)
    await staking.connect(staker).addStake(staked, amount)
  }
}
