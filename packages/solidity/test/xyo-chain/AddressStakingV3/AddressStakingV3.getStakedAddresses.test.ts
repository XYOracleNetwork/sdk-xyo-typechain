import { expect } from 'chai'

import {
  addStakes, deployAddressStakingV3, mintAndApprove, xyo,
} from '../helpers/index.js'
import { ethers, loadFixture } from '../helpers/network.js'

describe('AddressStakingV3.getStakedAddresses', () => {
  describe('with single staker', () => {
    it('should show address when address has enough staked', async () => {
      // Arrange
      const [_, staked, staker] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      const minStake = await staking.minStake()
      const amount = minStake + 1n
      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked, amount)

      // Act
      const addresses = await staking.getStakedAddresses()

      // Assert
      expect(addresses.length).to.equal(1)
      expect(addresses[0]).to.equal(staked.address)
    })
    it('should show address when address does not have enough staked', async () => {
      // Arrange
      const [_, staked, staker] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      const minStake = await staking.minStake()
      const amount = minStake - 1n
      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked, amount)

      // Act
      const addresses = await staking.getStakedAddresses()

      // Assert
      expect(addresses.length).to.equal(1)
      expect(addresses[0]).to.equal(staked.address)
    })
  })
  describe('with multiple stakers', () => {
    it('should show address when address has enough staked', async () => {
      // Arrange
      const [_, staked, stakerA, stakerB] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      const stakers = new Set([stakerA, stakerB])
      const minStake = await staking.minStake()
      for (const staker of stakers) {
        const amount = (minStake / 2n) + 1n
        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked, amount)
      }

      // Act
      const addresses = await staking.getStakedAddresses()

      // Assert
      expect(addresses.length).to.equal(1)
      expect(addresses[0]).to.equal(staked.address)
    })
    it('should show address when address does not have enough staked', async () => {
      // Arrange
      const [_, staked, stakerA, stakerB] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      const stakers = new Set([stakerA, stakerB])
      const minStake = await staking.minStake()
      for (const staker of stakers) {
        const amount = (minStake / 2n) - 1n
        await mintAndApprove(token, staker, staking, amount)
        await staking.connect(staker).addStake(staked, amount)
      }

      // Act
      const addresses = await staking.getStakedAddresses()

      // Assert
      expect(addresses.length).to.equal(1)
      expect(addresses[0]).to.equal(staked.address)
    })
  })
  describe('with removed stake', () => {
    it('should show address when address has enough staked', async () => {
      // Arrange
      const [_, staked, staker] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      const minStake = await staking.minStake()
      const amount = minStake * 2n * 2n
      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked, amount / 2n)
      await staking.connect(staker).addStake(staked, amount / 2n)
      await staking.connect(staker).removeStake(0)

      // Act
      const addresses = await staking.getStakedAddresses()

      // Assert
      expect(addresses.length).to.equal(1)
      expect(addresses[0]).to.equal(staked.address)
    })
    it('should show address when address does not have enough staked', async () => {
      // Arrange
      const [_, staked, staker] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      const minStake = await staking.minStake()
      const amount = minStake * 2n * 2n
      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked, amount / 2n)
      await staking.connect(staker).addStake(staked, amount / 2n)
      await staking.connect(staker).removeStake(0)
      await staking.connect(staker).removeStake(1)

      // Act
      const addresses = await staking.getStakedAddresses()

      // Assert
      expect(addresses.length).to.equal(1)
      expect(addresses[0]).to.equal(staked.address)
    })
  })
  describe('with slashed stake', () => {
    it('should show address when address has enough staked', async () => {
      // Arrange
      const [owner, staked, staker] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      const minStake = await staking.minStake()
      const amount = minStake * 2n
      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked, amount / 2n)
      await staking.connect(staker).addStake(staked, amount / 2n)
      await staking.connect(owner).slashStake(staked, amount / 2n)

      // Act
      const addresses = await staking.getStakedAddresses()

      // Assert
      expect(addresses.length).to.equal(1)
      expect(addresses[0]).to.equal(staked.address)
    })
    it('should show address when address does not have enough staked', async () => {
      // Arrange
      const [owner, staked, staker] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      const minStake = await staking.minStake()
      const amount = minStake * 2n
      await mintAndApprove(token, staker, staking, amount)
      await staking.connect(staker).addStake(staked, amount / 2n)
      await staking.connect(staker).addStake(staked, amount / 2n)
      await staking.connect(owner).slashStake(staked, amount / 2n)
      await staking.connect(owner).slashStake(staked, amount / 2n)

      // Act
      const addresses = await staking.getStakedAddresses()

      // Assert
      expect(addresses.length).to.equal(1)
      expect(addresses[0]).to.equal(staked.address)
    })
  })
  describe('when active stake returns to zero', () => {
    it('lists the address once after it is staked again', async () => {
      const [_, staked, staker] = await ethers.getSigners()
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      await addStakes(staking, token, staked.address, [{ amount: xyo(1), staker }])
      await staking.connect(staker).removeStake(0)
      expect(await staking.activeByAddressStaked(staked)).to.equal(0n)
      await addStakes(staking, token, staked.address, [{ amount: xyo(1), staker }])

      expect([...await staking.getStakedAddresses()]).to.deep.equal([staked.address])
    })
  })
})
