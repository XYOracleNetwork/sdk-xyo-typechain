import { expect } from 'chai'

import {
  addStakes, advanceBlocks, deployAddressStakingV2, deployStakedXyoChainV2, expectCountersMatchStakes, expectStakeEventInvariant, getTxStakeEvents, xyo,
} from '../helpers/index.js'
import { ethers, loadFixture } from '../helpers/network.js'

const amounts1To10 = Array.from({ length: 10 }, (_, i) => xyo(i + 1))

describe('AddressStakingV2 displacement', () => {
  describe('when the lowest stake is already pending', () => {
    it('keeps the active total equal to the remaining positions', async () => {
      const [_, producer, staker, newcomer] = await ethers.getSigners()
      const { chain, token } = await loadFixture(deployStakedXyoChainV2)
      await addStakes(chain, token, producer.address, amounts1To10.map(amount => ({ amount, staker })))
      expect(await chain.activeByAddressStaked(producer)).to.equal(xyo(55))

      await chain.connect(staker).removeStake(0)
      const { removeBlock } = await chain.getStakeById(0)
      expect(await chain.activeByAddressStaked(producer)).to.equal(xyo(54))
      expect(await chain.pending()).to.equal(xyo(1))

      await token.mint(newcomer, xyo(11))
      await token.connect(newcomer).approve(chain, xyo(11))
      const stakerBalanceBefore = await token.balanceOf(staker)
      const tx = await chain.connect(newcomer).addStake(producer, xyo(11))

      const events = await getTxStakeEvents(chain, tx)
      expect(events.map(e => [e.name, e.id, e.amount])).to.deep.equal([
        ['StakeWithdrawn', 0n, xyo(1)],
        ['StakeAdded', 10n, xyo(11)],
      ])
      expect(await chain.activeByAddressStaked(producer)).to.equal(xyo(65))
      expect(await chain.active()).to.equal(xyo(65))
      expect(await chain.pending()).to.equal(0n)
      expect(await chain.withdrawn()).to.equal(xyo(1))
      expect(await chain.getStakeCountForAddress(producer)).to.equal(10)

      const displaced = await chain.getStakeById(0)
      expect(displaced.removeBlock).to.equal(removeBlock)
      expect(displaced.withdrawBlock).to.be.greaterThan(0n)
      expect(await token.balanceOf(staker) - stakerBalanceBefore).to.equal(xyo(1))

      await expectCountersMatchStakes(chain, token, [producer.address], [staker.address, newcomer.address])
      await expectStakeEventInvariant(chain)
    })

    it('does not revert when the displaced staker has no other active stake', async () => {
      const [_, producer, newcomer, ...rest] = await ethers.getSigners()
      const stakers = rest.slice(0, 10)
      const { chain, token } = await loadFixture(deployStakedXyoChainV2)
      await addStakes(chain, token, producer.address, amounts1To10.map((amount, i) => ({ amount, staker: stakers[i] })))
      const [lowestStaker] = stakers

      await chain.connect(lowestStaker).removeStake(0)
      expect(await chain.activeByStaker(lowestStaker)).to.equal(0n)

      await token.mint(newcomer, xyo(11))
      await token.connect(newcomer).approve(chain, xyo(11))
      const tx = chain.connect(newcomer).addStake(producer, xyo(11))
      await expect(tx).to.emit(chain, 'StakeWithdrawn').withArgs(producer.address, lowestStaker.address, 0n, xyo(1))
      await expect(tx).not.to.emit(chain, 'StakeRemoved')

      expect(await token.balanceOf(lowestStaker)).to.equal(xyo(1))
      expect(await chain.withdrawnByStaker(lowestStaker)).to.equal(xyo(1))
      await expectCountersMatchStakes(chain, token, [producer.address], [...stakers, newcomer].map(s => s.address))
      await expectStakeEventInvariant(chain)
    })

    it('lets the displaced staker remove and withdraw their stake on another address', async () => {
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
      expect(await token.balanceOf(staker)).to.equal(xyo(1))

      await chain.connect(staker).removeStake(1)
      await advanceBlocks(minWithdrawalBlocks)
      await chain.connect(staker).withdrawStake(1)

      expect(await token.balanceOf(staker)).to.equal(xyo(6))
      expect(await chain.activeByStaker(staker)).to.equal(0n)
      expect(await chain.pendingByStaker(staker)).to.equal(0n)
      expect(await chain.withdrawnByStaker(staker)).to.equal(xyo(6))
      expect(await chain.activeByAddressStaked(otherProducer)).to.equal(0n)
      await expectCountersMatchStakes(
        chain,
        token,
        [producer.address, otherProducer.address],
        [staker, newcomer, ...fillers].map(s => s.address),
      )
      await expectStakeEventInvariant(chain)
    })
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
