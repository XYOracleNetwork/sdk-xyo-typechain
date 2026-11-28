import { expect } from 'chai'

import {
  addStakes, advanceBlocks, countStakeEventsById, deployAddressStakingV2, deployStakedXyoChainV2, getStakeEvents, xyo,
} from '../helpers/index.js'
import { ethers, loadFixture } from '../helpers/network.js'

// Records how the deployed V2 contract accounts for displacing a stake that is already pending.
// StakedXyoChainV3 changes this; see test/xyo-chain/AddressStakingV3/AddressStakingV3.displacement.test.ts
const amounts1To10 = Array.from({ length: 10 }, (_, i) => xyo(i + 1))

describe('AddressStakingV2 displacement of a pending stake (V2 behavior)', () => {
  it('counts the pending stake out of the active total a second time', async () => {
    const [_, producer, staker, newcomer] = await ethers.getSigners()
    const { chain, token } = await loadFixture(deployStakedXyoChainV2)
    await addStakes(chain, token, producer.address, amounts1To10.map(amount => ({ amount, staker })))
    await chain.connect(staker).removeStake(0)

    await token.mint(newcomer, xyo(11))
    await token.connect(newcomer).approve(chain, xyo(11))
    await chain.connect(newcomer).addStake(producer, xyo(11))

    // the positions held are 2 + 3 + ... + 10 + 11 = 65 XYO
    expect(await chain.activeByStaker(staker) + await chain.activeByStaker(newcomer)).to.equal(xyo(65))
    expect(await chain.activeByAddressStaked(producer)).to.equal(xyo(64))
    expect(await chain.active()).to.equal(xyo(64))
    // the displaced 1 XYO was paid out, but stays counted as pending
    expect((await chain.getStakeById(0)).withdrawBlock).to.be.greaterThan(0n)
    expect(await chain.pending()).to.equal(xyo(1))
    expect(countStakeEventsById(await getStakeEvents(chain)).get(0n)?.removed).to.equal(2)
  })

  it('reverts addStake when the displaced staker has no other active stake', async () => {
    const [_, producer, newcomer, ...rest] = await ethers.getSigners()
    const stakers = rest.slice(0, 10)
    const { chain, token } = await loadFixture(deployStakedXyoChainV2)
    await addStakes(chain, token, producer.address, amounts1To10.map((amount, i) => ({ amount, staker: stakers[i] })))
    await chain.connect(stakers[0]).removeStake(0)

    await token.mint(newcomer, xyo(11))
    await token.connect(newcomer).approve(chain, xyo(11))
    await expect(chain.connect(newcomer).addStake(producer, xyo(11))).to.be.revertedWithPanic(0x11)
  })

  it('leaves a later removeStake by the displaced staker unable to complete', async () => {
    const [_, producer, otherProducer, newcomer, staker, ...rest] = await ethers.getSigners()
    const fillers = rest.slice(0, 9)
    const {
      chain, token, minWithdrawalBlocks,
    } = await loadFixture(deployStakedXyoChainV2)
    await addStakes(chain, token, producer.address, [{ amount: xyo(1), staker }])
    await addStakes(chain, token, otherProducer.address, [{ amount: xyo(5), staker }])
    await addStakes(chain, token, producer.address, amounts1To10.slice(1).map((amount, i) => ({ amount, staker: fillers[i] })))
    await chain.connect(staker).removeStake(0)
    await token.mint(newcomer, xyo(11))
    await token.connect(newcomer).approve(chain, xyo(11))
    await chain.connect(newcomer).addStake(producer, xyo(11))

    await expect(chain.connect(staker).removeStake(1)).to.be.revertedWithPanic(0x11)
    await advanceBlocks(minWithdrawalBlocks)
    await expect(chain.connect(staker).withdrawStake(1)).to.be.revertedWith('Staking: not withdrawable')
    expect(await chain.activeByStaker(staker)).to.equal(xyo(5))
  })
})

describe('AddressStakingV2.getStakedAddresses after active stake returns to zero (V2 behavior)', () => {
  it('lists the address again when it is staked again', async () => {
    const [_, staked, staker] = await ethers.getSigners()
    const { staking, token } = await loadFixture(deployAddressStakingV2)
    await addStakes(staking, token, staked.address, [{ amount: xyo(1), staker }])
    await staking.connect(staker).removeStake(0)
    await addStakes(staking, token, staked.address, [{ amount: xyo(1), staker }])

    expect([...await staking.getStakedAddresses()]).to.deep.equal([staked.address, staked.address])
  })
})
