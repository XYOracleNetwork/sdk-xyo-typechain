import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/signers.js'
import { expect } from 'chai'
import { ZeroAddress } from 'ethers'

import { loadDepositBridge } from '../helpers/index.js'
import { ethers } from '../helpers/network.js'

describe('LiquidityPoolDepositBridge.Ownable', () => {
  let owner: HardhatEthersSigner
  let other: HardhatEthersSigner
  let user: HardhatEthersSigner

  beforeEach(async () => {
    [owner, other, , user] = await ethers.getSigners()
  })

  describe('ownership', () => {
    it('should move only once the new owner accepts', async () => {
      // Arrange
      const { bridge } = await loadDepositBridge()

      // Act / Assert
      await expect(bridge.connect(owner).transferOwnership(other.address))
        .to.emit(bridge, 'OwnershipTransferStarted').withArgs(owner.address, other.address)
      expect(await bridge.owner()).to.equal(owner.address)
      expect(await bridge.pendingOwner()).to.equal(other.address)
      await expect(bridge.connect(other).pause()).to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
      await expect(bridge.connect(user).acceptOwnership()).to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')

      await expect(bridge.connect(other).acceptOwnership())
        .to.emit(bridge, 'OwnershipTransferred').withArgs(owner.address, other.address)
      expect(await bridge.owner()).to.equal(other.address)
      expect(await bridge.pendingOwner()).to.equal(ZeroAddress)
      await expect(bridge.connect(owner).pause()).to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
      await bridge.connect(other).pause()
    })
    it('should not be transferable by non-owner', async () => {
      const { bridge } = await loadDepositBridge()
      await expect(bridge.connect(user).transferOwnership(user.address))
        .to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
      expect(await bridge.pendingOwner()).to.equal(ZeroAddress)
    })
    it('should not be renounceable', async () => {
      const { bridge } = await loadDepositBridge()
      for (const caller of [owner, user]) {
        await expect(bridge.connect(caller).renounceOwnership())
          .to.be.revertedWithCustomError(bridge, 'OwnershipCannotBeRenounced')
      }
      expect(await bridge.owner()).to.equal(owner.address)
    })
  })
})
