import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/signers.js'
import { expect } from 'chai'

import {
  expectDepositToSucceed, expectMintToSucceed, loadDepositBridge, MlDsa65DestPrefix, randomDestPayload, toDestPrefix,
} from '../helpers/index.js'
import { ethers } from '../helpers/network.js'

describe('LiquidityPoolDepositBridge.Pausable', () => {
  const amount = ethers.parseUnits('1000000', 18)

  let owner: HardhatEthersSigner
  let other: HardhatEthersSigner
  let user: HardhatEthersSigner

  beforeEach(async () => {
    [owner, other, , user] = await ethers.getSigners()
  })

  describe('when deployed', () => {
    it('should be paused', async () => {
      const { bridge } = await loadDepositBridge({ unpause: false })
      expect(await bridge.paused()).to.equal(true)
    })
    it('should reject deposits until the owner unpauses', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge({ unpause: false })
      await expectMintToSucceed(token, owner, user, amount)
      await token.connect(user).approve(await bridge.getAddress(), amount)

      // Act / Assert
      await expect(bridge.connect(user).depositToRemote(MlDsa65DestPrefix, randomDestPayload(), amount))
        .to.be.revertedWithCustomError(bridge, 'EnforcedPause')
      expect(await token.balanceOf(user.address)).to.equal(amount)
      expect(await bridge.nextBridgeToId()).to.equal(0n)

      await expect(bridge.connect(owner).unpause()).to.emit(bridge, 'Unpaused').withArgs(owner.address)
      await expectDepositToSucceed({
        bridge, from: user, amount, token,
      })
    })
    it('should not be unpausable by non-owner', async () => {
      const { bridge } = await loadDepositBridge({ unpause: false })
      await expect(bridge.connect(user).unpause()).to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
      expect(await bridge.paused()).to.equal(true)
    })
  })
  describe('pause', () => {
    describe('when called by owner', () => {
      it('should pause', async () => {
        // Arrange
        const { bridge } = await loadDepositBridge()
        expect(await bridge.paused()).to.equal(false)

        // Act
        await expect(bridge.connect(owner).pause()).to.emit(bridge, 'Paused').withArgs(owner.address)

        // Assert
        expect(await bridge.paused()).to.equal(true)
      })
    })
    describe('when called by non-owner', () => {
      it('should revert', async () => {
        // Arrange
        const { bridge } = await loadDepositBridge()
        expect(await bridge.paused()).to.equal(false)

        // Act/Assert
        await expect(bridge.connect(other).pause()).to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
        expect(await bridge.paused()).to.equal(false)
      })
    })
  })
  describe('unpause', () => {
    describe('when called by owner', () => {
      it('should unpause', async () => {
        // Arrange
        const { bridge } = await loadDepositBridge()
        await bridge.connect(owner).pause()
        expect(await bridge.paused()).to.equal(true)

        // Act
        await bridge.connect(owner).unpause()

        // Assert
        expect(await bridge.paused()).to.equal(false)
      })
      it('should revert if not paused', async () => {
        const { bridge } = await loadDepositBridge()
        await expect(bridge.connect(owner).unpause()).to.be.revertedWithCustomError(bridge, 'ExpectedPause')
      })
    })
    describe('when called by non-owner', () => {
      it('should revert', async () => {
        // Arrange
        const { bridge } = await loadDepositBridge()
        await bridge.connect(owner).pause()
        expect(await bridge.paused()).to.equal(true)

        // Act/Assert
        await expect(bridge.connect(other).unpause()).to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
        expect(await bridge.paused()).to.equal(true)
      })
    })
  })
  describe('when paused', () => {
    describe('should prevent calls to', () => {
      it('depositToRemote', async () => {
        // Arrange
        const { bridge, token } = await loadDepositBridge()
        await expectMintToSucceed(token, owner, user, amount * 2n)
        await expectDepositToSucceed({
          bridge, from: user, amount, token,
        })
        await token.connect(user).approve(await bridge.getAddress(), amount)

        // Act
        await bridge.connect(owner).pause()

        // Assert
        await expect(bridge.connect(user).depositToRemote(MlDsa65DestPrefix, randomDestPayload(), amount))
          .to.be.revertedWithCustomError(bridge, 'EnforcedPause')
        expect(await token.balanceOf(user.address)).to.equal(amount)
        expect(await bridge.nextBridgeToId()).to.equal(1n)
      })
      it('pause', async () => {
        // Arrange
        const { bridge } = await loadDepositBridge()

        // Act
        await bridge.connect(owner).pause()

        // Assert
        await expect(bridge.connect(owner).pause())
          .to.be.revertedWithCustomError(bridge, 'EnforcedPause')
      })
    })
    describe('should allow calls to', () => {
      it('setMinBridgeAmount', async () => {
        const { bridge } = await loadDepositBridge({ unpause: false })
        await bridge.connect(owner).setMinBridgeAmount(1n)
        expect(await bridge.minBridgeAmount()).to.equal(1n)
      })
      it('setMaxBridgeAmount', async () => {
        const { bridge } = await loadDepositBridge({ unpause: false })
        await bridge.connect(owner).setMaxBridgeAmount(amount)
        expect(await bridge.maxBridgeAmount()).to.equal(amount)
      })
      it('allowDestPrefix', async () => {
        const { bridge } = await loadDepositBridge({ unpause: false })
        await bridge.connect(owner).allowDestPrefix(toDestPrefix('qm87'))
        expect(await bridge.isDestPrefixAllowed(toDestPrefix('qm87'))).to.equal(true)
      })
      it('removeDestPrefix', async () => {
        const { bridge } = await loadDepositBridge({ unpause: false })
        await bridge.connect(owner).removeDestPrefix(MlDsa65DestPrefix)
        expect(await bridge.isDestPrefixAllowed(MlDsa65DestPrefix)).to.equal(false)
      })
      it('unpause', async () => {
        // Arrange
        const { bridge } = await loadDepositBridge()

        // Act
        await bridge.connect(owner).pause()

        // Assert
        await bridge.connect(owner).unpause()
        expect(await bridge.paused()).to.equal(false)
      })
    })
    it('should take deposits again once unpaused', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, user, amount)
      await bridge.connect(owner).pause()

      // Act
      await bridge.connect(owner).unpause()

      // Assert
      await expectDepositToSucceed({
        bridge, from: user, amount, token,
      })
    })
  })
})
