import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/signers.js'
import { expect } from 'chai'

import {
  DefaultMaxDepositAmount, DefaultMinDepositAmount, expectDepositToSucceed, expectMintToSucceed, loadDepositBridge, MlDsa65DestPrefix,
  randomDestPayload,
} from '../helpers/index.js'
import { ethers } from '../helpers/network.js'

describe('LiquidityPoolDepositBridge.Limits', () => {
  const amount = ethers.parseUnits('1000000', 18)
  const qm65 = MlDsa65DestPrefix

  let owner: HardhatEthersSigner
  let user: HardhatEthersSigner

  beforeEach(async () => {
    const signers = await ethers.getSigners()
    owner = signers[0]
    user = signers[3]
  })

  describe('setMinBridgeAmount', () => {
    it('should set the minimum and emit the event', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      const newMin = DefaultMinDepositAmount * 2n

      // Act / Assert
      await expect(bridge.connect(owner).setMinBridgeAmount(newMin))
        .to.emit(bridge, 'MinBridgeAmountUpdated').withArgs(DefaultMinDepositAmount, newMin)
      expect(await bridge.minBridgeAmount()).to.equal(newMin)
      await token.connect(owner).mint(user.address, newMin * 2n)
      await token.connect(user).approve(await bridge.getAddress(), newMin * 2n)
      await expect(bridge.connect(user).depositToRemote(qm65, randomDestPayload(), newMin - 1n))
        .to.be.revertedWithCustomError(bridge, 'BridgeAmountBelowMin').withArgs(newMin - 1n, newMin)
      await expectDepositToSucceed({
        bridge, from: user, amount: newMin, token,
      })
    })
    it('should revert if set to 0', async () => {
      const { bridge } = await loadDepositBridge()
      await expect(bridge.connect(owner).setMinBridgeAmount(0n))
        .to.be.revertedWithCustomError(bridge, 'BridgeAmountLimitsInvalid').withArgs(0n, DefaultMaxDepositAmount)
      expect(await bridge.minBridgeAmount()).to.equal(DefaultMinDepositAmount)
    })
    it('should allow the smallest minimum', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, user, 1n)

      // Act
      await bridge.connect(owner).setMinBridgeAmount(1n)

      // Assert
      expect(await bridge.minBridgeAmount()).to.equal(1n)
      await expectDepositToSucceed({
        bridge, from: user, amount: 1n, token,
      })
    })
    it('should allow a minimum equal to the maximum', async () => {
      const { bridge } = await loadDepositBridge()
      await bridge.connect(owner).setMinBridgeAmount(DefaultMaxDepositAmount)
      expect(await bridge.minBridgeAmount()).to.equal(DefaultMaxDepositAmount)
    })
    it('should revert if more than the maximum', async () => {
      const { bridge } = await loadDepositBridge()
      const newMin = DefaultMaxDepositAmount + 1n
      await expect(bridge.connect(owner).setMinBridgeAmount(newMin))
        .to.be.revertedWithCustomError(bridge, 'BridgeAmountLimitsInvalid').withArgs(newMin, DefaultMaxDepositAmount)
      expect(await bridge.minBridgeAmount()).to.equal(DefaultMinDepositAmount)
    })
    it('should revert when called by non-owner', async () => {
      const { bridge } = await loadDepositBridge()
      await expect(bridge.connect(user).setMinBridgeAmount(1n))
        .to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
    })
  })
  describe('setMaxBridgeAmount', () => {
    it('should set the maximum and emit the event', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      const newMax = DefaultMinDepositAmount * 2n

      // Act / Assert
      await expect(bridge.connect(owner).setMaxBridgeAmount(newMax))
        .to.emit(bridge, 'MaxBridgeAmountUpdated').withArgs(DefaultMaxDepositAmount, newMax)
      expect(await bridge.maxBridgeAmount()).to.equal(newMax)
      await token.connect(owner).mint(user.address, newMax * 2n)
      await token.connect(user).approve(await bridge.getAddress(), newMax * 2n)
      await expect(bridge.connect(user).depositToRemote(qm65, randomDestPayload(), newMax + 1n))
        .to.be.revertedWithCustomError(bridge, 'BridgeAmountExceedsMax').withArgs(newMax + 1n, newMax)
      await expectDepositToSucceed({
        bridge, from: user, amount: newMax, token,
      })
    })
    it('should allow a maximum equal to the minimum', async () => {
      const { bridge } = await loadDepositBridge()
      await bridge.connect(owner).setMaxBridgeAmount(DefaultMinDepositAmount)
      expect(await bridge.maxBridgeAmount()).to.equal(DefaultMinDepositAmount)
    })
    it('should revert if set to 0', async () => {
      const { bridge } = await loadDepositBridge()
      await expect(bridge.connect(owner).setMaxBridgeAmount(0n))
        .to.be.revertedWithCustomError(bridge, 'BridgeAmountLimitsInvalid').withArgs(DefaultMinDepositAmount, 0n)
      expect(await bridge.maxBridgeAmount()).to.equal(DefaultMaxDepositAmount)
    })
    it('should revert if less than the minimum', async () => {
      const { bridge } = await loadDepositBridge()
      const newMax = DefaultMinDepositAmount - 1n
      await expect(bridge.connect(owner).setMaxBridgeAmount(newMax))
        .to.be.revertedWithCustomError(bridge, 'BridgeAmountLimitsInvalid').withArgs(DefaultMinDepositAmount, newMax)
      expect(await bridge.maxBridgeAmount()).to.equal(DefaultMaxDepositAmount)
    })
    it('should revert when called by non-owner', async () => {
      const { bridge } = await loadDepositBridge()
      await expect(bridge.connect(user).setMaxBridgeAmount(amount))
        .to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
    })
  })
})
