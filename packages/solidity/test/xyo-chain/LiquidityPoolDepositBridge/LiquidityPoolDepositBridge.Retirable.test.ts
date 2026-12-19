import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/signers.js'
import { expect } from 'chai'

import {
  expectDepositToSucceed, expectMintToSucceed, loadDepositBridge, MlDsa65DestPrefix, randomDestPayload, toDestPrefix,
} from '../helpers/index.js'
import { ethers } from '../helpers/network.js'

describe('LiquidityPoolDepositBridge.Retirable', () => {
  const amount = ethers.parseUnits('1000000', 18)

  let owner: HardhatEthersSigner
  let other: HardhatEthersSigner
  let user: HardhatEthersSigner

  beforeEach(async () => {
    [owner, other, , user] = await ethers.getSigners()
  })

  describe('retire', () => {
    describe('when called by owner', () => {
      it('should pause the contract', async () => {
        // Arrange
        const { bridge } = await loadDepositBridge()
        expect(await bridge.paused()).to.equal(false)

        // Act
        await expect(bridge.connect(owner).retire()).to.emit(bridge, 'Retired').withArgs(owner.address)

        // Assert
        expect(await bridge.paused()).to.equal(true)
      })
      it('should allow already paused contract', async () => {
        // Arrange
        const { bridge } = await loadDepositBridge()
        await bridge.connect(owner).pause()
        expect(await bridge.paused()).to.equal(true)

        // Act
        await bridge.connect(owner).retire()

        // Assert
        expect(await bridge.paused()).to.equal(true)
        expect(await bridge.retired()).to.equal(true)
      })
      it('should allow a contract that was never unpaused', async () => {
        // Arrange
        const { bridge } = await loadDepositBridge({ unpause: false })

        // Act
        await bridge.connect(owner).retire()

        // Assert
        expect(await bridge.paused()).to.equal(true)
        expect(await bridge.retired()).to.equal(true)
      })
    })
    describe('when called by non-owner', () => {
      it('should revert', async () => {
        // Arrange
        const { bridge } = await loadDepositBridge()

        // Act/Assert
        await expect(bridge.connect(other).retire())
          .to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
        expect(await bridge.retired()).to.equal(false)
      })
    })
  })
  describe('when retired', () => {
    it('should indicate retired', async () => {
      // Arrange
      const { bridge } = await loadDepositBridge()
      expect(await bridge.retired()).to.equal(false)

      // Act
      await bridge.connect(owner).retire()

      // Assert
      expect(await bridge.retired()).to.equal(true)
    })
    it('should still return earlier deposits', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, user, amount)
      const destPayload = randomDestPayload()
      const { id } = await expectDepositToSucceed({
        bridge, from: user, amount, token, destPayload,
      })

      // Act
      await bridge.connect(owner).retire()

      // Assert
      expect(await bridge.nextBridgeToId()).to.equal(id)
      const stored = await bridge.deposits(id)
      expect(stored.srcAddress).to.equal(user.address)
      expect(stored.destPrefix).to.equal(MlDsa65DestPrefix)
      expect(stored.destPayload).to.equal(destPayload)
      expect(stored.amount).to.equal(amount)
    })
    describe('should prevent calls to', () => {
      it('depositToRemote', async () => {
        // Arrange
        const { bridge, token } = await loadDepositBridge()
        await expectMintToSucceed(token, owner, user, amount)
        await token.connect(user).approve(await bridge.getAddress(), amount)

        // Act
        await bridge.connect(owner).retire()

        // Assert
        await expect(bridge.connect(user).depositToRemote(MlDsa65DestPrefix, randomDestPayload(), amount))
          .to.be.revertedWithCustomError(bridge, 'ContractRetired')
        expect(await token.balanceOf(user.address)).to.equal(amount)
        expect(await bridge.nextBridgeToId()).to.equal(0n)
      })
      it('setMinBridgeAmount', async () => {
        const { bridge } = await loadDepositBridge()
        await bridge.connect(owner).retire()
        await expect(bridge.connect(owner).setMinBridgeAmount(1n))
          .to.be.revertedWithCustomError(bridge, 'ContractRetired')
      })
      it('setMaxBridgeAmount', async () => {
        const { bridge } = await loadDepositBridge()
        await bridge.connect(owner).retire()
        await expect(bridge.connect(owner).setMaxBridgeAmount(amount))
          .to.be.revertedWithCustomError(bridge, 'ContractRetired')
      })
      it('allowDestPrefix', async () => {
        const { bridge } = await loadDepositBridge()
        await bridge.connect(owner).retire()
        await expect(bridge.connect(owner).allowDestPrefix(toDestPrefix('qm87')))
          .to.be.revertedWithCustomError(bridge, 'ContractRetired')
      })
      it('removeDestPrefix', async () => {
        const { bridge } = await loadDepositBridge()
        await bridge.connect(owner).retire()
        await expect(bridge.connect(owner).removeDestPrefix(MlDsa65DestPrefix))
          .to.be.revertedWithCustomError(bridge, 'ContractRetired')
      })
      it('pause', async () => {
        const { bridge } = await loadDepositBridge()
        await bridge.connect(owner).retire()
        await expect(bridge.connect(owner).pause())
          .to.be.revertedWithCustomError(bridge, 'ContractRetired')
      })
      it('unpause', async () => {
        const { bridge } = await loadDepositBridge()
        await bridge.connect(owner).retire()
        await expect(bridge.connect(owner).unpause())
          .to.be.revertedWithCustomError(bridge, 'ContractRetired')
        expect(await bridge.paused()).to.equal(true)
      })
      it('retire', async () => {
        const { bridge } = await loadDepositBridge()
        await bridge.connect(owner).retire()
        await expect(bridge.connect(owner).retire())
          .to.be.revertedWithCustomError(bridge, 'ContractRetired')
      })
    })
  })
})
