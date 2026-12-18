import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/signers.js'
import { expect } from 'chai'
import {
  ZeroHash, zeroPadBytes, zeroPadValue,
} from 'ethers'

import {
  expectDepositToSucceed, expectMintToSucceed, loadDepositBridge, MlDsa65DestPrefix, randomDestPayload, toDestPrefix,
} from '../helpers/index.js'
import { ethers } from '../helpers/network.js'

describe('LiquidityPoolDepositBridge.DestPrefix', () => {
  const amount = ethers.parseUnits('1000000', 18)
  const qm65 = MlDsa65DestPrefix

  let owner: HardhatEthersSigner
  let user: HardhatEthersSigner

  beforeEach(async () => {
    const signers = await ethers.getSigners()
    owner = signers[0]
    user = signers[3]
  })

  describe('allowDestPrefix', () => {
    const qm87 = toDestPrefix('qm87')

    it('should allow the prefix and emit the event', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, user, amount * 2n)
      expect(await bridge.isDestPrefixAllowed(qm87)).to.equal(false)

      // Act / Assert
      await expect(bridge.connect(owner).allowDestPrefix(qm87)).to.emit(bridge, 'DestPrefixAllowed').withArgs(qm87)
      expect(await bridge.isDestPrefixAllowed(qm87)).to.equal(true)
      expect([...await bridge.allowedDestPrefixes()]).to.deep.equal([qm65, qm87])
      await expectDepositToSucceed({
        bridge, from: user, amount, token, destPrefix: qm87,
      })
      await expectDepositToSucceed({
        bridge, from: user, amount, token, destPrefix: qm65,
      })
    })
    it('should accept one character and 32 characters', async () => {
      const { bridge } = await loadDepositBridge()
      const longest = toDestPrefix('abcdefghijklmnopqrstuvwxyz012345')
      await bridge.connect(owner).allowDestPrefix(toDestPrefix('q'))
      await bridge.connect(owner).allowDestPrefix(longest)
      expect([...await bridge.allowedDestPrefixes()]).to.deep.equal([qm65, toDestPrefix('q'), longest])
    })
    it('should revert if already allowed', async () => {
      const { bridge } = await loadDepositBridge()
      await expect(bridge.connect(owner).allowDestPrefix(qm65))
        .to.be.revertedWithCustomError(bridge, 'DestPrefixAlreadyAllowed').withArgs(qm65)
    })
    it('should revert when called by non-owner', async () => {
      const { bridge } = await loadDepositBridge()
      await expect(bridge.connect(user).allowDestPrefix(qm87))
        .to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
      expect(await bridge.isDestPrefixAllowed(qm87)).to.equal(false)
    })

    describe('should revert for a prefix', () => {
      const invalidPrefixes = {
        'that is empty, as a legacy address would have': ZeroHash,
        'that is right-aligned': zeroPadValue('0x716d3635', 32),
        'in upper case': toDestPrefix('QM87'),
        'with a space': toDestPrefix('qm 87'),
        'with punctuation': toDestPrefix('qm-87'),
        'with a character just below 0': zeroPadBytes('0x71' + '2f', 32),
        'with a character just above 9': zeroPadBytes('0x71' + '3a', 32),
        'with a character just below a': zeroPadBytes('0x71' + '60', 32),
        'with a character just above z': zeroPadBytes('0x71' + '7b', 32),
        'with a zero byte inside it': zeroPadBytes('0x716d003837', 32),
        'with a non-zero last byte after the padding': '0x716d3837' + '00'.repeat(27) + '71',
        'that is not ASCII': zeroPadBytes('0x71c3a9', 32),
      }
      for (const [title, destPrefix] of Object.entries(invalidPrefixes)) {
        it(title, async () => {
          const { bridge } = await loadDepositBridge()
          await expect(bridge.connect(owner).allowDestPrefix(destPrefix))
            .to.be.revertedWithCustomError(bridge, 'DestPrefixInvalid').withArgs(destPrefix)
          expect([...await bridge.allowedDestPrefixes()]).to.deep.equal([qm65])
        })
      }
    })
  })
  describe('removeDestPrefix', () => {
    it('should stop deposits to the prefix and emit the event', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, user, amount * 2n)
      const { id } = await expectDepositToSucceed({
        bridge, from: user, amount, token,
      })
      await token.connect(user).approve(await bridge.getAddress(), amount)

      // Act / Assert
      await expect(bridge.connect(owner).removeDestPrefix(qm65)).to.emit(bridge, 'DestPrefixRemoved').withArgs(qm65)
      expect(await bridge.isDestPrefixAllowed(qm65)).to.equal(false)
      expect([...await bridge.allowedDestPrefixes()]).to.deep.equal([])
      await expect(bridge.connect(user).depositToRemote(qm65, randomDestPayload(), amount))
        .to.be.revertedWithCustomError(bridge, 'BridgeDestPrefixNotAllowed').withArgs(qm65)
      expect(await token.balanceOf(user.address)).to.equal(amount)

      // the earlier deposit is still recorded
      expect((await bridge.deposits(id)).destPrefix).to.equal(qm65)
    })
    it('should leave other prefixes allowed', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      const qm87 = toDestPrefix('qm87')
      await expectMintToSucceed(token, owner, user, amount)
      await bridge.connect(owner).allowDestPrefix(qm87)

      // Act
      await bridge.connect(owner).removeDestPrefix(qm65)

      // Assert
      expect([...await bridge.allowedDestPrefixes()]).to.deep.equal([qm87])
      await expectDepositToSucceed({
        bridge, from: user, amount, token, destPrefix: qm87,
      })
    })
    it('should allow the prefix to be allowed again', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, user, amount)
      await bridge.connect(owner).removeDestPrefix(qm65)

      // Act
      await bridge.connect(owner).allowDestPrefix(qm65)

      // Assert
      expect([...await bridge.allowedDestPrefixes()]).to.deep.equal([qm65])
      await expectDepositToSucceed({
        bridge, from: user, amount, token,
      })
    })
    it('should revert if not allowed', async () => {
      const { bridge } = await loadDepositBridge()
      const qm87 = toDestPrefix('qm87')
      await expect(bridge.connect(owner).removeDestPrefix(qm87))
        .to.be.revertedWithCustomError(bridge, 'DestPrefixNotAllowed').withArgs(qm87)
    })
    it('should revert when called by non-owner', async () => {
      const { bridge } = await loadDepositBridge()
      await expect(bridge.connect(user).removeDestPrefix(qm65))
        .to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
      expect(await bridge.isDestPrefixAllowed(qm65)).to.equal(true)
    })
  })
})
