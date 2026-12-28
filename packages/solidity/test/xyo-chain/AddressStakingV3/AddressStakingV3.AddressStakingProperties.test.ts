import { expect } from 'chai'

import {
  advanceBlocks, deployAddressStakingV3, mintAndApprove, NETWORK_STAKING_ADDRESS,
} from '../helpers/index.js'
import { ethers, loadFixture } from '../helpers/network.js'

describe('AddressStakingV3.AddressStakingProperties', () => {
  const amount = ethers.parseUnits('1000', 18)

  describe('active', () => {
    it('should reflect correct amount after staking', async () => {
      const [_, staker, staked1, staked2] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked1, amount / 2n)
      await staking.connect(staker).addStake(staked2, amount / 2n)

      const globalActive = await staking.active()

      expect(globalActive).to.equal(amount)
    })
    it('should reflect correct amount after removal', async () => {
      const [_, staker, staked1, staked2] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked1, amount / 2n)
      await staking.connect(staker).addStake(staked2, amount / 2n)

      await staking.connect(staker).removeStake(0)

      const globalActive = await staking.active()

      expect(globalActive).to.equal(amount / 2n)
    })
    it('should reflect correct amount after withdraw', async () => {
      const [_, staker, staked1, staked2] = await ethers.getSigners()
      const {
        staking, token, minWithdrawalBlocks,
      } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked1, amount / 2n)
      await staking.connect(staker).addStake(staked2, amount / 2n)

      await staking.connect(staker).removeStake(0)
      await advanceBlocks(minWithdrawalBlocks)
      await staking.connect(staker).withdrawStake(0)

      const globalActive = await staking.active()

      expect(globalActive).to.equal(amount / 2n)
    })
  })

  describe('activeByStaker', () => {
    describe('for staker address', () => {
      it('should reflect correct amount after staking', async () => {
        const [_, staker, staked1, staked2] = await ethers.getSigners()
        const { staking, token } = await loadFixture(deployAddressStakingV3)

        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked1, amount / 2n)
        await staking.connect(staker).addStake(staked2, amount / 2n)

        const activeForStaker = await staking.activeByStaker(staker)

        expect(activeForStaker).to.equal(amount)
      })
      it('should reflect correct amount after removal', async () => {
        const [_, staker, staked1, staked2] = await ethers.getSigners()
        const { staking, token } = await loadFixture(deployAddressStakingV3)

        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked1, amount / 2n)
        await staking.connect(staker).addStake(staked2, amount / 2n)
        await staking.connect(staker).removeStake(0)

        const activeForStaker = await staking.activeByStaker(staker)

        expect(activeForStaker).to.equal(amount / 2n)
      })
      it('should reflect correct amount after withdraw', async () => {
        const [_, staker, staked1, staked2] = await ethers.getSigners()
        const {
          staking, token, minWithdrawalBlocks,
        } = await loadFixture(deployAddressStakingV3)

        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked1, amount / 2n)
        await staking.connect(staker).addStake(staked2, amount / 2n)
        await staking.connect(staker).removeStake(0)
        await advanceBlocks(minWithdrawalBlocks)
        await staking.connect(staker).withdrawStake(0)

        const activeForStaker = await staking.activeByStaker(staker)

        expect(activeForStaker).to.equal(amount / 2n)
      })
    })
    describe('for non-staker address', () => {
      it('should be 0', async () => {
        const [_, staker, staked1, staked2, other] = await ethers.getSigners()
        const { staking, token } = await loadFixture(deployAddressStakingV3)

        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked1, amount / 2n)
        await staking.connect(staker).addStake(staked2, amount / 2n)

        const activeForStaker = await staking.activeByStaker(other)

        expect(activeForStaker).to.equal(0)
      })
    })
  })

  describe('activeByAddressStaked', () => {
    describe('for staked address', () => {
      it('should reflect correct amount after staking', async () => {
        const [_, staker, staked1, staked2] = await ethers.getSigners()
        const { staking, token } = await loadFixture(deployAddressStakingV3)

        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked1, amount / 2n)
        await staking.connect(staker).addStake(staked2, amount / 2n)

        const activeForTarget = await staking.activeByAddressStaked(staked1)

        expect(activeForTarget).to.equal(amount / 2n)
      })
      it('should be 0 after removal', async () => {
        const [_, staker, staked1, staked2] = await ethers.getSigners()
        const { staking, token } = await loadFixture(deployAddressStakingV3)

        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked1, amount / 2n)
        await staking.connect(staker).addStake(staked2, amount / 2n)
        await staking.connect(staker).removeStake(0)

        const activeForTarget = await staking.activeByAddressStaked(staked1)

        expect(activeForTarget).to.equal(0n)
      })
      it('should be 0 after withdraw', async () => {
        const [_, staker, staked1, staked2] = await ethers.getSigners()
        const {
          staking, token, minWithdrawalBlocks,
        } = await loadFixture(deployAddressStakingV3)

        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked1, amount / 2n)
        await staking.connect(staker).addStake(staked2, amount / 2n)
        await staking.connect(staker).removeStake(0)
        await advanceBlocks(minWithdrawalBlocks)
        await staking.connect(staker).withdrawStake(0)

        const activeForTarget = await staking.activeByAddressStaked(staked1)

        expect(activeForTarget).to.equal(0n)
      })
    })
    describe('for non-staked address', () => {
      it('should be 0', async () => {
        const [_, staker, staked1, staked2, other] = await ethers.getSigners()
        const { staking, token } = await loadFixture(deployAddressStakingV3)

        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked1, amount / 2n)
        await staking.connect(staker).addStake(staked2, amount / 2n)

        const activeForTarget = await staking.activeByAddressStaked(other)

        expect(activeForTarget).to.equal(0)
      })
    })
  })

  describe('atRiskPendingByAddressStaked', () => {
    it('should reflect in-window pending amount after removal', async () => {
      const [_, staker, staked1, staked2] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked1, amount / 2n)
      await staking.connect(staker).addStake(staked2, amount / 2n)
      await staking.connect(staker).removeStake(0)

      expect(await staking.atRiskPendingByAddressStaked(staked1)).to.equal(amount / 2n)
      expect(await staking.atRiskPendingByAddressStaked(staked2)).to.equal(0n)
    })
    it('should drop to 0 once pending stake becomes withdrawable even before withdraw', async () => {
      const [_, staker, staked1] = await ethers.getSigners()
      const {
        staking, token, minWithdrawalBlocks,
      } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked1, amount)
      await staking.connect(staker).removeStake(0)
      expect(await staking.atRiskPendingByAddressStaked(staked1)).to.equal(amount)

      await advanceBlocks(minWithdrawalBlocks)
      expect(await staking.atRiskPendingByAddressStaked(staked1)).to.equal(0n)

      await staking.connect(staker).withdrawStake(0)
      expect(await staking.atRiskPendingByAddressStaked(staked1)).to.equal(0n)
    })
    it('should always return 0 for the unslashable network staking address', async () => {
      const [_, staker] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(NETWORK_STAKING_ADDRESS, amount)
      await staking.connect(staker).removeStake(0)

      expect(await staking.atRiskPendingByAddressStaked(NETWORK_STAKING_ADDRESS)).to.equal(0n)
    })
  })

  describe('minWithdrawalBlocks', () => {
    it('should return correct minWithdrawalBlocks', async () => {
      const { staking, minWithdrawalBlocks } = await loadFixture(deployAddressStakingV3)
      const result = await staking.minWithdrawalBlocks()
      expect(result).to.equal(minWithdrawalBlocks)
    })
  })

  describe('pending', () => {
    it('should reflect correct amount after removal', async () => {
      const [_, staker] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staker, amount)
      await staking.connect(staker).removeStake(0)

      const globalPending = await staking.pending()

      expect(globalPending).to.equal(amount)
    })
    it('should be 0 after withdraw', async () => {
      const [_, staker] = await ethers.getSigners()
      const {
        staking, token, minWithdrawalBlocks,
      } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staker, amount)
      await staking.connect(staker).removeStake(0)
      await advanceBlocks(minWithdrawalBlocks)
      await staking.connect(staker).withdrawStake(0)

      const globalPending = await staking.pending()

      expect(globalPending).to.equal(0n)
    })
  })

  describe('pendingByStaker', () => {
    it('should reflect correct amount after removal', async () => {
      const [_, staker] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staker, amount)
      await staking.connect(staker).removeStake(0)

      const pendingForStaker = await staking.pendingByStaker(staker)

      expect(pendingForStaker).to.equal(amount)
    })
    it('should be 0 after withdraw', async () => {
      const [_, staker] = await ethers.getSigners()
      const {
        staking, token, minWithdrawalBlocks,
      } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staker, amount)
      await staking.connect(staker).removeStake(0)
      await advanceBlocks(minWithdrawalBlocks)
      await staking.connect(staker).withdrawStake(0)

      const pendingForStaker = await staking.pendingByStaker(staker)

      expect(pendingForStaker).to.equal(0n)
    })
  })

  describe('withdrawn', () => {
    it('should reflect correct amount after withdrawal', async () => {
      const [_, staker] = await ethers.getSigners()
      const {
        staking, token, minWithdrawalBlocks,
      } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staker, amount)
      await staking.connect(staker).removeStake(0)
      await advanceBlocks(minWithdrawalBlocks)
      await staking.connect(staker).withdrawStake(0)

      const globalWithdrawn = await staking.withdrawn()

      expect(globalWithdrawn).to.equal(amount)
    })
  })

  describe('withdrawnByStaker', () => {
    it('should be 0 before withdrawal', async () => {
      const [_, staker] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staker, amount)
      await staking.connect(staker).removeStake(0)

      const withdrawnForStaker = await staking.withdrawnByStaker(staker)

      expect(withdrawnForStaker).to.equal(0n)
    })
    it('should reflect correct amount after withdrawal', async () => {
      const [_, staker] = await ethers.getSigners()
      const {
        staking, token, minWithdrawalBlocks,
      } = await loadFixture(deployAddressStakingV3)

      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staker, amount)
      await staking.connect(staker).removeStake(0)
      await advanceBlocks(minWithdrawalBlocks)
      await staking.connect(staker).withdrawStake(0)

      const withdrawnForStaker = await staking.withdrawnByStaker(staker)

      expect(withdrawnForStaker).to.equal(amount)
    })
  })

  describe('unlimitedStakerAddress', () => {
    it('should be the network staking address', async () => {
      const { staking } = await loadFixture(deployAddressStakingV3)
      expect(await staking.unlimitedStakerAddress()).to.equal(NETWORK_STAKING_ADDRESS)
    })
  })
})
