import { expect } from 'chai'

import {
  addStakes, advanceBlocks, deployStakedXyoChainV3, expectCountersMatchStakes, expectStakeEventInvariant, getTxStakeEvents, xyo,
} from '../helpers/index.js'
import { ethers, loadFixture } from '../helpers/network.js'

// StakedXyoChainV3 is deployed with 10 slots per staked address, as on mainnet
const amounts1To10 = Array.from({ length: 10 }, (_, i) => xyo(i + 1))

describe('AddressStakingV3 displacement', () => {
  describe('when the lowest stake is already pending', () => {
    it('keeps the active total equal to the remaining positions', async () => {
      const [_, producer, staker, newcomer] = await ethers.getSigners()
      const { chain, token } = await loadFixture(deployStakedXyoChainV3)
      await addStakes(chain, token, producer.address, amounts1To10.map(amount => ({ amount, staker })))
      expect(await chain.activeByAddressStaked(producer)).to.equal(xyo(55))

      // the 1 XYO position (id 0) starts its withdrawal window
      await chain.connect(staker).removeStake(0)
      const { removeBlock } = await chain.getStakeById(0)
      expect(await chain.activeByAddressStaked(producer)).to.equal(xyo(54))
      expect(await chain.pending()).to.equal(xyo(1))

      // a larger stake pushes the pending 1 XYO position out
      await token.mint(newcomer, xyo(11))
      await token.connect(newcomer).approve(chain, xyo(11))
      const stakerBalanceBefore = await token.balanceOf(staker)
      const tx = await chain.connect(newcomer).addStake(producer, xyo(11))

      const events = await getTxStakeEvents(chain, tx)
      expect(events.map(e => [e.name, e.id, e.amount])).to.deep.equal([
        ['StakeWithdrawn', 0n, xyo(1)],
        ['StakeAdded', 10n, xyo(11)],
      ])
      // 2 + 3 + ... + 10 + 11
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
      const { chain, token } = await loadFixture(deployStakedXyoChainV3)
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
      } = await loadFixture(deployStakedXyoChainV3)

      // staker: 1 XYO on producer (id 0) and 5 XYO on otherProducer (id 1)
      await addStakes(chain, token, producer.address, [{ amount: xyo(1), staker }])
      await addStakes(chain, token, otherProducer.address, [{ amount: xyo(5), staker }])
      await addStakes(chain, token, producer.address, amounts1To10.slice(1).map((amount, i) => ({ amount, staker: fillers[i] })))

      await chain.connect(staker).removeStake(0)
      await token.mint(newcomer, xyo(11))
      await token.connect(newcomer).approve(chain, xyo(11))
      await chain.connect(newcomer).addStake(producer, xyo(11))
      expect(await token.balanceOf(staker)).to.equal(xyo(1))

      // the 5 XYO stake on otherProducer is still fully removable and withdrawable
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

    it('still requires the new stake to be larger than the pending stake', async () => {
      const [_, producer, staker, newcomer] = await ethers.getSigners()
      const { chain, token } = await loadFixture(deployStakedXyoChainV3)
      await addStakes(chain, token, producer.address, amounts1To10.map(amount => ({ amount, staker })))
      await chain.connect(staker).removeStake(0)

      await token.mint(newcomer, xyo(1))
      await token.connect(newcomer).approve(chain, xyo(1))
      await expect(chain.connect(newcomer).addStake(producer, xyo(1))).to.be.revertedWith('Stake amount too low')

      const lowest = await chain.getStakeById(0)
      expect(lowest.removeBlock).to.be.greaterThan(0n)
      expect(lowest.withdrawBlock).to.equal(0n)
      expect(await chain.getStakeCountForAddress(producer)).to.equal(10)
      expect(await chain.pending()).to.equal(xyo(1))
    })

    it('leaves a displaced stake out of later slashes', async () => {
      const [owner, producer, staker, newcomer] = await ethers.getSigners()
      const { chain, token } = await loadFixture(deployStakedXyoChainV3)
      await addStakes(chain, token, producer.address, amounts1To10.map(amount => ({ amount, staker })))
      await chain.connect(staker).removeStake(0)
      await token.mint(newcomer, xyo(11))
      await token.connect(newcomer).approve(chain, xyo(11))
      await chain.connect(newcomer).addStake(producer, xyo(11))

      // 6.5 XYO is 10% of the 65 XYO still at risk
      await expect(chain.connect(owner).slashStake(producer, xyo(65) / 10n)).to.emit(chain, 'StakeSlashed').withArgs(producer.address, xyo(65) / 10n)

      expect((await chain.getStakeById(0)).amount).to.equal(xyo(1))
      expect(await chain.slashed()).to.equal(xyo(65) / 10n)
      expect(await chain.activeByAddressStaked(producer)).to.equal(xyo(65) - xyo(65) / 10n)
      await expectCountersMatchStakes(chain, token, [producer.address], [staker.address, newcomer.address])
    })
  })

  describe('when the lowest stake is active', () => {
    it('removes and withdraws it once', async () => {
      const [_, producer, newcomer, ...rest] = await ethers.getSigners()
      const stakers = rest.slice(0, 10)
      const { chain, token } = await loadFixture(deployStakedXyoChainV3)
      await addStakes(chain, token, producer.address, amounts1To10.map((amount, i) => ({ amount, staker: stakers[i] })))

      await token.mint(newcomer, xyo(11))
      await token.connect(newcomer).approve(chain, xyo(11))
      const tx = await chain.connect(newcomer).addStake(producer, xyo(11))

      const events = await getTxStakeEvents(chain, tx)
      expect(events.map(e => [e.name, e.id, e.amount])).to.deep.equal([
        ['StakeRemoved', 0n, xyo(1)],
        ['StakeWithdrawn', 0n, xyo(1)],
        ['StakeAdded', 10n, xyo(11)],
      ])
      expect(await chain.activeByAddressStaked(producer)).to.equal(xyo(65))
      expect(await token.balanceOf(stakers[0])).to.equal(xyo(1))
      await expectCountersMatchStakes(chain, token, [producer.address], [...stakers, newcomer].map(s => s.address))
      await expectStakeEventInvariant(chain)
    })
  })

  describe('when a pending stake has passed its withdrawal window', () => {
    it('frees the slot without withdrawing the stake for its owner', async () => {
      const [_, producer, staker, newcomer] = await ethers.getSigners()
      const {
        chain, token, minWithdrawalBlocks,
      } = await loadFixture(deployStakedXyoChainV3)
      await addStakes(chain, token, producer.address, amounts1To10.map(amount => ({ amount, staker })))
      await chain.connect(staker).removeStake(9)
      await advanceBlocks(minWithdrawalBlocks)

      // smaller than every position, but the withdrawable 10 XYO stake no longer holds a slot
      await token.mint(newcomer, xyo(1) / 2n)
      await token.connect(newcomer).approve(chain, xyo(1) / 2n)
      const tx = await chain.connect(newcomer).addStake(producer, xyo(1) / 2n)
      const events = await getTxStakeEvents(chain, tx)
      expect(events.map(e => e.name)).to.deep.equal(['StakeAdded'])
      expect((await chain.getStakeById(9)).withdrawBlock).to.equal(0n)
      expect(await chain.pending()).to.equal(xyo(10))

      await chain.connect(staker).withdrawStake(9)
      expect(await token.balanceOf(staker)).to.equal(xyo(10))
      await expectCountersMatchStakes(chain, token, [producer.address], [staker.address, newcomer.address])
      await expectStakeEventInvariant(chain)
    })
  })

  describe('after displacement', () => {
    it('refuses to remove or withdraw the displaced stake again', async () => {
      const [_, producer, staker, newcomer] = await ethers.getSigners()
      const { chain, token } = await loadFixture(deployStakedXyoChainV3)
      await addStakes(chain, token, producer.address, amounts1To10.map(amount => ({ amount, staker })))
      await chain.connect(staker).removeStake(0)
      await token.mint(newcomer, xyo(11))
      await token.connect(newcomer).approve(chain, xyo(11))
      await chain.connect(newcomer).addStake(producer, xyo(11))

      await expect(chain.connect(staker).removeStake(0)).to.be.revertedWith('Staking: not removable')
      await expect(chain.connect(staker).withdrawStake(0)).to.be.revertedWith('Staking: not withdrawable')
    })
  })
})
