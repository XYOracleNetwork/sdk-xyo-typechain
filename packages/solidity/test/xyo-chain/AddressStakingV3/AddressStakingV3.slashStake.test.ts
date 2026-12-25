import { expect } from 'chai'

import {
  advanceBlocks, deployAddressStakingV3, mintAndApprove, NETWORK_STAKING_ADDRESS,
} from '../helpers/index.js'
import { ethers, loadFixture } from '../helpers/network.js'

describe('AddressStakingV3.slashStake', () => {
  const amount = ethers.parseUnits('1000', 18)

  describe('with amount', () => {
    it('less than amount staked should allow slashing', async () => {
      // Arrange
      const [owner, staker, staked] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked, amount)
      expect(await staking.active()).to.equal(amount)
      expect(await staking.activeByAddressStaked(staked)).to.equal(amount)
      expect(await staking.activeByStaker(staker)).to.equal(amount)
      expect(await staking.slashed()).to.equal(0n)

      // Act
      const tx = await staking.connect(owner).slashStake(staked, amount / 2n)

      // Assert
      await expect(tx).to.emit(staking, 'StakeSlashed')
      expect(await staking.active()).to.equal(amount / 2n)
      expect(await staking.activeByAddressStaked(staked)).to.equal(amount / 2n)
      expect(await staking.activeByStaker(staker)).to.equal(amount / 2n)
      expect(await staking.slashed()).to.equal(amount / 2n)
    })
    it('equal to amount staked should allow slashing', async () => {
      // Arrange
      const [owner, staker, staked] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked, amount)
      expect(await staking.active()).to.equal(amount)
      expect(await staking.activeByAddressStaked(staked)).to.equal(amount)
      expect(await staking.activeByStaker(staker)).to.equal(amount)
      expect(await staking.slashed()).to.equal(0n)

      // Act
      const tx = await staking.connect(owner).slashStake(staked, amount)

      // Assert
      await expect(tx).to.emit(staking, 'StakeSlashed')
      expect(await staking.active()).to.equal(0n)
      expect(await staking.activeByAddressStaked(staked)).to.equal(0n)
      expect(await staking.activeByStaker(staker)).to.equal(0n)
      expect(await staking.slashed()).to.equal(amount)
    })
    it('more than amount staked should slash all available', async () => {
      // Arrange
      const [owner, staker, staked] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked, amount)
      expect(await staking.active()).to.equal(amount)
      expect(await staking.activeByStaker(staker)).to.equal(amount)
      expect(await staking.activeByAddressStaked(staked)).to.equal(amount)
      expect(await staking.slashed()).to.equal(0n)

      // Act
      const tx = await staking.connect(owner).slashStake(staked, amount * 2n)

      // Assert
      await expect(tx).to.emit(staking, 'StakeSlashed')
      expect(await staking.active()).to.equal(0n)
      expect(await staking.activeByAddressStaked(staked)).to.equal(0n)
      expect(await staking.activeByStaker(staker)).to.equal(0n)
      expect(await staking.slashed()).to.equal(amount)
    })
    it('should revert for non-staker', async () => {
      const [owner, staker, staked, other] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked, amount)
      expect(await staking.active()).to.equal(amount)
      expect(await staking.activeByAddressStaked(staked)).to.equal(amount)
      expect(await staking.activeByStaker(staker)).to.equal(amount)
      expect(await staking.slashed()).to.equal(0n)

      await expect(
        staking.connect(owner).slashStake(other, amount / 2n),
      ).to.revert(ethers)
      expect(await staking.active()).to.equal(amount)
      expect(await staking.activeByAddressStaked(other)).to.equal(0n)
      expect(await staking.activeByAddressStaked(staked)).to.equal(amount)
      expect(await staking.activeByStaker(other)).to.equal(0n)
      expect(await staking.activeByStaker(staker)).to.equal(amount)
      expect(await staking.slashed()).to.equal(0n)
    })
  })
  describe('should update totals', () => {
    describe('with only active stake', () => {
      it('should be reduced by amount', async () => {
        // Arrange
        const [owner, staker, staked] = await ethers.getSigners()
        const { staking, token } = await loadFixture(deployAddressStakingV3)
        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked, amount)
        expect(await staking.active()).to.equal(amount)
        expect(await staking.activeByAddressStaked(staked)).to.equal(amount)
        expect(await staking.activeByStaker(staker)).to.equal(amount)
        expect(await staking.slashed()).to.equal(0n)

        // Act
        await staking.connect(owner).slashStake(staked, amount / 2n)

        // Assert
        expect(await staking.active()).to.equal(amount / 2n)
        expect(await staking.activeByStaker(staker)).to.equal(amount / 2n)
        expect(await staking.activeByAddressStaked(staked)).to.equal(amount / 2n)
        expect(await staking.slashed()).to.equal(amount / 2n)
      })
    })
    describe('with only pending stake', () => {
      it('should be reduced by amount', async () => {
        // Arrange
        const [owner, staker, staked] = await ethers.getSigners()
        const { staking, token } = await loadFixture(deployAddressStakingV3)
        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked, amount)
        await staking.connect(staker).removeStake(0)
        expect(await staking.active()).to.equal(0)
        expect(await staking.activeByAddressStaked(staked)).to.equal(0n)
        expect(await staking.activeByStaker(staker)).to.equal(0n)
        expect(await staking.pending()).to.equal(amount)
        expect(await staking.slashed()).to.equal(0n)

        // Act
        await staking.connect(owner).slashStake(staked, amount / 2n)

        // Assert
        expect(await staking.active()).to.equal(0n)
        expect(await staking.activeByAddressStaked(staked)).to.equal(0n)
        expect(await staking.activeByStaker(staker)).to.equal(0n)
        expect(await staking.pending()).to.equal(amount / 2n)
        expect(await staking.slashed()).to.equal(amount / 2n)
      })
    })
    describe('with removable stake', () => {
      it('should be reduced by amount', async () => {
        // Arrange
        const [owner, staker, staked] = await ethers.getSigners()
        const { staking, token } = await loadFixture(deployAddressStakingV3)
        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked, amount / 2n)
        await staking.connect(staker).addStake(staked, amount / 2n)

        expect(await staking.activeByStaker(staker)).to.equal(amount)
        expect(await staking.activeByAddressStaked(staked)).to.equal(amount)

        await staking.connect(staker).removeStake(0)
        const minWithDrawBlocks = await staking.minWithdrawalBlocks()
        await advanceBlocks(minWithDrawBlocks + 1n)
        await staking.connect(staker).withdrawStake(0)
        const remainingStake = amount / 2n

        expect(await staking.active()).to.equal(remainingStake)
        expect(await staking.activeByAddressStaked(staked)).to.equal(remainingStake)
        expect(await staking.activeByStaker(staker)).to.equal(remainingStake)
        expect(await staking.pending()).to.equal(0n)
        expect(await staking.slashed()).to.equal(0n)

        // Act
        await staking.connect(owner).slashStake(staked, remainingStake)

        // Assert
        expect(await staking.activeByAddressStaked(staked)).to.equal(0n)
        expect(await staking.activeByStaker(staker)).to.equal(0n)
        expect(await staking.pending()).to.equal(0n)
        expect(await staking.slashed()).to.equal(remainingStake)
        expect(await staking.active()).to.equal(0n)
      })
      it('should slash remaining active in full when pending is already withdrawable', async () => {
        const [owner, staker, staked] = await ethers.getSigners()
        const { staking, token } = await loadFixture(deployAddressStakingV3)
        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked, amount / 2n)
        await staking.connect(staker).addStake(staked, amount / 2n)
        await staking.connect(staker).removeStake(0)
        const minWithDrawBlocks = await staking.minWithdrawalBlocks()
        await advanceBlocks(minWithDrawBlocks + 1n)

        const remainingStake = amount / 2n
        await staking.connect(owner).slashStake(staked, remainingStake)

        expect(await staking.active()).to.equal(0n)
        expect(await staking.activeByAddressStaked(staked)).to.equal(0n)
        expect(await staking.pending()).to.equal(remainingStake)
        expect(await staking.slashed()).to.equal(remainingStake)
      })
    })
    describe('with active and pending stake', () => {
      describe('when equal', () => {
        it('should be reduced equivalently', async () => {
          // Arrange
          const [owner, staker, staked] = await ethers.getSigners()
          const { staking, token } = await loadFixture(deployAddressStakingV3)
          await mintAndApprove(token, staker, staking, amount)
          await staking.connect(staker).addStake(staked, amount / 2n)
          await staking.connect(staker).addStake(staked, amount / 2n)
          await staking.connect(staker).removeStake(0)
          expect(await staking.active()).to.equal(amount / 2n)
          expect(await staking.activeByAddressStaked(staked)).to.equal(amount / 2n)
          expect(await staking.activeByStaker(staker)).to.equal(amount / 2n)
          expect(await staking.pending()).to.equal(amount / 2n)

          // Act
          const slashAmount = amount / 2n
          await staking.connect(owner).slashStake(staked, slashAmount)

          // Assert
          const activeAmount = slashAmount / 2n
          const pendingAmount = slashAmount / 2n
          expect(await staking.active()).to.equal(activeAmount)
          expect(await staking.activeByAddressStaked(staked)).to.equal(activeAmount)
          expect(await staking.activeByStaker(staker)).to.equal(activeAmount)
          expect(await staking.pending()).to.equal(pendingAmount)
          expect(await staking.slashed()).to.equal(slashAmount)
        })
      })
    })
  })
  it('should revert when slashing the unlimited network staking address', async () => {
    const [owner, staker] = await ethers.getSigners()
    const { staking, token } = await loadFixture(deployAddressStakingV3)

    await mintAndApprove(token, staker, staking, amount)
    await staking.connect(staker).addStake(NETWORK_STAKING_ADDRESS, amount)

    await expect(
      staking.connect(owner).slashStake(NETWORK_STAKING_ADDRESS, amount / 2n),
    ).to.be.revertedWith('Staking: unslashable address')
    expect(await staking.activeByAddressStaked(NETWORK_STAKING_ADDRESS)).to.equal(amount)
    expect(await staking.slashed()).to.equal(0n)
  })
  it('when called by non-owner should revert', async () => {
    const [_owner, staker, staked, other] = await ethers.getSigners()
    const { staking, token } = await loadFixture(deployAddressStakingV3)

    await mintAndApprove(token, staker, staking, amount)
    await staking.connect(staker).addStake(staked, amount)

    await expect(
      staking.connect(other).slashStake(staked, amount / 2n),
    ).to.revert(ethers)
    expect(await staking.slashed()).to.equal(0n)
  })
})
