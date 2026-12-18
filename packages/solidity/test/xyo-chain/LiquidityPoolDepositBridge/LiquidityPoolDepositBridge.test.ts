import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/signers.js'
import { expect } from 'chai'
import {
  AbiCoder, getCreateAddress, id as keccakId, ZeroAddress, ZeroHash, zeroPadBytes, zeroPadValue,
} from 'ethers'

import { assertEx } from '../helpers/guards.js'
import {
  DefaultMaxDepositAmount, DefaultMinDepositAmount, deployLiquidityPoolBridge, deployTestERC20,
  expectBridgeToSucceed, expectDepositToSucceed, expectMintToSucceed, loadDepositBridge, MlDsa65DestPrefix, randomDestPayload, toDestPrefix,
} from '../helpers/index.js'
import { ethers, loadFixture } from '../helpers/network.js'

describe('LiquidityPoolDepositBridge', () => {
  const amount = ethers.parseUnits('1000000', 18)
  const remoteChain = '0x0000000000000000000000000000000000000001'
  const zeroPayload = '0x0000000000000000000000000000000000000000'
  // `qm65` written out, so the helper and the contract constant are checked against the bytes themselves
  const qm65 = '0x716d363500000000000000000000000000000000000000000000000000000000'

  let owner: HardhatEthersSigner
  let other: HardhatEthersSigner
  let liquidity: HardhatEthersSigner
  let user: HardhatEthersSigner
  let user2: HardhatEthersSigner

  beforeEach(async () => {
    [owner, other, liquidity, user, user2] = await ethers.getSigners()
  })

  const deployArgs = async (overrides: Partial<{
    liquiditySource: string
    max: bigint
    min: bigint
    owner: string
    remoteChain: string
    token: string
  }> = {}) => {
    const { token } = await loadFixture(deployTestERC20)
    const args = {
      remoteChain, token: await token.getAddress(), liquiditySource: liquidity.address, owner: owner.address, min: 1n, max: 2n, ...overrides,
    }
    return [args.remoteChain, args.token, args.liquiditySource, args.owner, args.min, args.max] as const
  }

  describe('constructor', () => {
    it('should revert if remoteChain is 0', async () => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      await expect(factory.deploy(...await deployArgs({ remoteChain: ZeroAddress })))
        .to.be.revertedWithCustomError(factory, 'RemoteChainZero')
    })
    it('should revert if token is 0', async () => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      await expect(factory.deploy(...await deployArgs({ token: ZeroAddress })))
        .to.be.revertedWithCustomError(factory, 'TokenZero')
    })
    it('should revert if liquiditySource is 0', async () => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      await expect(factory.deploy(...await deployArgs({ liquiditySource: ZeroAddress })))
        .to.be.revertedWithCustomError(factory, 'LiquiditySourceInvalid').withArgs(ZeroAddress)
    })
    it('should revert if liquiditySource is the contract itself', async () => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      const args = await deployArgs()
      const self = getCreateAddress({ from: owner.address, nonce: await owner.getNonce() })
      await expect(factory.deploy(args[0], args[1], self, args[3], args[4], args[5]))
        .to.be.revertedWithCustomError(factory, 'LiquiditySourceInvalid').withArgs(self)
    })
    it('should revert if owner is 0', async () => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      await expect(factory.deploy(...await deployArgs({ owner: ZeroAddress })))
        .to.be.revertedWithCustomError(factory, 'OwnableInvalidOwner').withArgs(ZeroAddress)
    })
    it('should revert if maxBridgeAmount is 0', async () => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      await expect(factory.deploy(...await deployArgs({ min: 0n, max: 0n })))
        .to.be.revertedWithCustomError(factory, 'BridgeAmountLimitsInvalid').withArgs(0n, 0n)
    })
    it('should revert if minBridgeAmount is 0', async () => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      await expect(factory.deploy(...await deployArgs({ min: 0n, max: 2n })))
        .to.be.revertedWithCustomError(factory, 'BridgeAmountLimitsInvalid').withArgs(0n, 2n)
    })
    it('should revert if minBridgeAmount is more than maxBridgeAmount', async () => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      await expect(factory.deploy(...await deployArgs({ min: 3n, max: 2n })))
        .to.be.revertedWithCustomError(factory, 'BridgeAmountLimitsInvalid').withArgs(3n, 2n)
    })
    it('should accept a minimum equal to the maximum', async () => {
      const { bridge: exact } = await loadDepositBridge({ minBridgeAmount: 5n, maxBridgeAmount: 5n })
      expect(await exact.minBridgeAmount()).to.equal(5n)
      expect(await exact.maxBridgeAmount()).to.equal(5n)
    })
    it('should set the initial state', async () => {
      const { bridge, token } = await loadDepositBridge({ unpause: false })

      expect(await bridge.remoteChain()).to.equal(remoteChain)
      expect(await bridge.token()).to.equal(await token.getAddress())
      expect(await bridge.liquiditySource()).to.equal(liquidity.address)
      expect(await bridge.owner()).to.equal(owner.address)
      expect(await bridge.pendingOwner()).to.equal(ZeroAddress)
      expect(await bridge.minBridgeAmount()).to.equal(DefaultMinDepositAmount)
      expect(await bridge.maxBridgeAmount()).to.equal(DefaultMaxDepositAmount)
      expect(await bridge.nextBridgeToId()).to.equal(0n)
      expect(await bridge.paused()).to.equal(true)
      expect(await bridge.retired()).to.equal(false)
    })
    it('should allow only qm65', async () => {
      const { bridge } = await loadDepositBridge({ unpause: false })

      expect(MlDsa65DestPrefix).to.equal(qm65)
      expect(await bridge.ML_DSA_65_DEST_PREFIX()).to.equal(qm65)
      expect([...await bridge.allowedDestPrefixes()]).to.deep.equal([qm65])
      expect(await bridge.isDestPrefixAllowed(qm65)).to.equal(true)
      expect(await bridge.isDestPrefixAllowed(ZeroHash)).to.equal(false)
    })
    it('should emit the ownership, prefix and paused events', async () => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      const bridge = await factory.connect(other).deploy(...await deployArgs())
      const tx = bridge.deploymentTransaction()

      await expect(tx).to.emit(bridge, 'OwnershipTransferred').withArgs(ZeroAddress, owner.address)
      await expect(tx).to.emit(bridge, 'DestPrefixAllowed').withArgs(qm65)
      await expect(tx).to.emit(bridge, 'Paused').withArgs(other.address)
    })
    it('should give the deployer no owner rights', async () => {
      // Arrange: deployed by the first signer, owned by another account
      const { bridge } = await loadDepositBridge({ owner: other.address, unpause: false })
      expect(await bridge.owner()).to.equal(other.address)

      // Act / Assert
      const asDeployer = bridge.connect(owner)
      for (const call of [
        () => asDeployer.unpause(),
        () => asDeployer.retire(),
        () => asDeployer.setMinBridgeAmount(1n),
        () => asDeployer.setMaxBridgeAmount(amount),
        () => asDeployer.allowDestPrefix(toDestPrefix('qm87')),
        () => asDeployer.removeDestPrefix(qm65),
        () => asDeployer.transferOwnership(owner.address),
        () => asDeployer.acceptOwnership(),
      ]) {
        await expect(call()).to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount').withArgs(owner.address)
      }
    })
  })
  describe('depositToRemote', () => {
    it('should move the tokens to the liquidity source, record the deposit and emit the event', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, user, amount)
      const destPayload = randomDestPayload()

      // Act / Assert
      const { id } = await expectDepositToSucceed({
        bridge, from: user, amount, token, destPayload,
      })
      expect(id).to.equal(1n)
      expect(await token.balanceOf(liquidity.address)).to.equal(amount)
      expect(await token.balanceOf(user.address)).to.equal(0n)
    })
    it('should work for the owner like for anyone else', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, owner, amount)

      // Act / Assert
      await expectDepositToSucceed({
        bridge, from: owner, amount, token,
      })
    })
    it('should return the id of the deposit', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, user, amount * 2n)
      await expectDepositToSucceed({
        bridge, from: user, amount, token,
      })
      await token.connect(user).approve(await bridge.getAddress(), amount)

      // Act
      const id = await bridge.connect(user).depositToRemote.staticCall(qm65, randomDestPayload(), amount)

      // Assert
      expect(id).to.equal(2n)
    })
    it('should number deposits from 1, as LiquidityPoolBridge does', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      const tokenAddress = await token.getAddress()
      const legacyFixture = () => deployLiquidityPoolBridge(tokenAddress)
      const { bridge: legacyBridge } = await loadFixture(legacyFixture)
      const count = 5
      await expectMintToSucceed(token, owner, user, amount * BigInt(count * 2))
      expect(await bridge.nextBridgeToId()).to.equal(await legacyBridge.nextBridgeToId())

      // Act / Assert
      for (let i = 1; i <= count; i++) {
        const { id } = await expectDepositToSucceed({
          bridge, from: user, amount, token,
        })
        const { event } = await expectBridgeToSucceed({
          bridge: legacyBridge, from: user, to: other, amount, token,
        })
        expect(id).to.equal(BigInt(i))
        expect(id).to.equal(event.args.id)
        expect(await bridge.nextBridgeToId()).to.equal(await legacyBridge.nextBridgeToId())
      }
    })
    it('should keep every deposit under its own id', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, user, amount)
      await expectMintToSucceed(token, owner, user2, amount)
      const deposits = [
        {
          from: user, amount: amount / 4n, destPayload: randomDestPayload(),
        },
        {
          from: user2, amount, destPayload: randomDestPayload(),
        },
        {
          from: user, amount: amount / 2n, destPayload: randomDestPayload(),
        },
      ]

      // Act
      for (const deposit of deposits) {
        await expectDepositToSucceed({
          bridge, token, ...deposit,
        })
      }

      // Assert
      expect(await bridge.nextBridgeToId()).to.equal(3n)
      for (const [index, deposit] of deposits.entries()) {
        const stored = await bridge.deposits(index + 1)
        expect(stored.srcAddress).to.equal(deposit.from.address)
        expect(stored.destPrefix).to.equal(qm65)
        expect(stored.destPayload).to.equal(deposit.destPayload)
        expect(stored.amount).to.equal(deposit.amount)
      }
      for (const unknownId of [0n, 4n]) {
        const empty = await bridge.deposits(unknownId)
        expect(empty.srcAddress).to.equal(ZeroAddress)
        expect(empty.destPrefix).to.equal(ZeroHash)
        expect(empty.destPayload).to.equal(zeroPayload)
        expect(empty.amount).to.equal(0n)
      }
    })
    it('should accept the same destination more than once', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, user, amount * 2n)
      const destPayload = randomDestPayload()

      // Act / Assert
      const first = await expectDepositToSucceed({
        bridge, from: user, amount, token, destPayload,
      })
      const second = await expectDepositToSucceed({
        bridge, from: user, amount, token, destPayload,
      })
      expect(second.id).to.equal(first.id + 1n)
    })
    it('should never hold tokens or use an allowance from the liquidity source', async () => {
      // Arrange: the liquidity source approves this bridge, as it does the existing one
      const { bridge, token } = await loadDepositBridge()
      const bridgeAddress = await bridge.getAddress()
      await expectMintToSucceed(token, owner, liquidity, amount)
      await token.connect(liquidity).approve(bridgeAddress, amount)
      await token.connect(owner).mint(user.address, amount * 3n)

      // Act
      for (let i = 0; i < 3; i++) {
        await expectDepositToSucceed({
          bridge, from: user, amount, token,
        })
      }

      // Assert
      expect(await token.balanceOf(bridgeAddress)).to.equal(0n)
      expect(await token.balanceOf(liquidity.address)).to.equal(amount * 4n)
      expect(await token.allowance(liquidity.address, bridgeAddress)).to.equal(amount)
    })
    it('should only ever take tokens from the caller', async () => {
      // Arrange: one account holds tokens and has approved the bridge, another calls it
      const { bridge, token } = await loadDepositBridge()
      await expectMintToSucceed(token, owner, user, amount)
      await token.connect(user).approve(await bridge.getAddress(), amount)

      // Act / Assert
      await expect(bridge.connect(user2).depositToRemote(qm65, randomDestPayload(), amount))
        .to.be.revertedWithCustomError(token, 'ERC20InsufficientAllowance')
      expect(await token.balanceOf(user.address)).to.equal(amount)
      expect(await token.allowance(user.address, await bridge.getAddress())).to.equal(amount)
      expect(await bridge.nextBridgeToId()).to.equal(0n)
    })
    it('should accept the minimum and the maximum amount', async () => {
      // Arrange
      const { bridge, token } = await loadDepositBridge()
      await token.connect(owner).mint(user.address, DefaultMinDepositAmount + DefaultMaxDepositAmount)

      // Act / Assert
      await expectDepositToSucceed({
        bridge, from: user, amount: DefaultMinDepositAmount, token,
      })
      await expectDepositToSucceed({
        bridge, from: user, amount: DefaultMaxDepositAmount, token,
      })
    })

    describe('event', () => {
      const signature = 'DepositedToRemote(uint256,address,bytes20,bytes32,uint256,address)'

      it('should have the id, source and destination payload as topics', async () => {
        // Arrange
        const { bridge, token } = await loadDepositBridge()
        await expectMintToSucceed(token, owner, user, amount)
        const destPayload = randomDestPayload()

        // Act
        const { id, log } = await expectDepositToSucceed({
          bridge, from: user, amount, token, destPayload,
        })

        // Assert: a bytes20 topic is left-aligned, an address topic is right-aligned
        expect([...log.topics]).to.deep.equal([
          keccakId(signature),
          zeroPadValue(ethers.toBeHex(id), 32),
          zeroPadValue(user.address, 32).toLowerCase(),
          zeroPadBytes(destPayload, 32),
        ])
        expect(log.data).to.equal(AbiCoder.defaultAbiCoder().encode(['bytes32', 'uint256', 'address'], [qm65, amount, remoteChain]))
      })
      it('should not be readable as a LiquidityPoolBridge event', async () => {
        // Arrange
        const { bridge, token } = await loadDepositBridge()
        await expectMintToSucceed(token, owner, user, amount)
        const legacy = await ethers.getContractFactory('LiquidityPoolBridge')

        // Act
        const { log } = await expectDepositToSucceed({
          bridge, from: user, amount, token,
        })

        // Assert
        expect(bridge.interface.getEvent('DepositedToRemote').format('sighash')).to.equal(signature)
        for (const legacyEvent of ['BridgedToRemote', 'BridgedFromRemote']) {
          expect(log.topics[0]).not.to.equal(assertEx(legacy.interface.getEvent(legacyEvent)).topicHash)
        }
        expect(legacy.interface.parseLog(log)).to.equal(null)
        expect(bridge.interface.fragments.some(fragment => fragment.type === 'event' && fragment.format('sighash').startsWith('Bridged'))).to.equal(false)
      })
    })

    describe('should revert before any token moves', () => {
      // The depositor holds no tokens and has approved nothing, so a revert
      // with one of the bridge's own errors was raised before the token call
      const expectRejected = async (
        destPrefix: string,
        destPayload: string,
        depositAmount: bigint,
        error: string,
        args: unknown[],
      ) => {
        const { bridge, token } = await loadDepositBridge()
        expect(await token.balanceOf(user.address)).to.equal(0n)
        expect(await token.allowance(user.address, await bridge.getAddress())).to.equal(0n)

        await expect(bridge.connect(user).depositToRemote(destPrefix, destPayload, depositAmount))
          .to.be.revertedWithCustomError(bridge, error).withArgs(...args)
        expect(await bridge.nextBridgeToId()).to.equal(0n)
      }

      const prefixesNotAllowed = {
        'that is not allowed': toDestPrefix('qm87'),
        'that is empty, as a legacy address would have': ZeroHash,
        'that is right-aligned': zeroPadValue('0x716d3635', 32),
        'in upper case': toDestPrefix('QM65'),
        'followed by other characters': toDestPrefix('qm65x'),
        'cut short': toDestPrefix('qm6'),
      }
      for (const [title, destPrefix] of Object.entries(prefixesNotAllowed)) {
        it(`a prefix ${title}`, async () => {
          await expectRejected(destPrefix, randomDestPayload(), amount, 'BridgeDestPrefixNotAllowed', [destPrefix])
        })
      }
      it('a zero payload', async () => {
        await expectRejected(qm65, zeroPayload, amount, 'BridgeDestPayloadZero', [])
      })
      it('a zero amount', async () => {
        await expectRejected(qm65, randomDestPayload(), 0n, 'BridgeAmountZero', [])
      })
      it('an amount below the minimum', async () => {
        const below = DefaultMinDepositAmount - 1n
        await expectRejected(qm65, randomDestPayload(), below, 'BridgeAmountBelowMin', [below, DefaultMinDepositAmount])
      })
      it('an amount above the maximum', async () => {
        const above = DefaultMaxDepositAmount + 1n
        await expectRejected(qm65, randomDestPayload(), above, 'BridgeAmountExceedsMax', [above, DefaultMaxDepositAmount])
      })
    })

    describe('should revert and record nothing', () => {
      it('if the depositor has not approved the amount', async () => {
        // Arrange
        const { bridge, token } = await loadDepositBridge()
        await expectMintToSucceed(token, owner, user, amount)
        await token.connect(user).approve(await bridge.getAddress(), amount - 1n)

        // Act / Assert
        await expect(bridge.connect(user).depositToRemote(qm65, randomDestPayload(), amount))
          .to.be.revertedWithCustomError(token, 'ERC20InsufficientAllowance')
        expect(await bridge.nextBridgeToId()).to.equal(0n)
        expect(await token.balanceOf(user.address)).to.equal(amount)
      })
      it('if the depositor does not hold the amount', async () => {
        // Arrange
        const { bridge, token } = await loadDepositBridge()
        await expectMintToSucceed(token, owner, user, amount / 2n)
        await token.connect(user).approve(await bridge.getAddress(), amount)

        // Act / Assert
        await expect(bridge.connect(user).depositToRemote(qm65, randomDestPayload(), amount))
          .to.be.revertedWithCustomError(token, 'ERC20InsufficientBalance')
        expect(await bridge.nextBridgeToId()).to.equal(0n)
        expect(await token.balanceOf(user.address)).to.equal(amount / 2n)
      })
      it('if the token is not a contract', async () => {
        // Arrange
        const { bridge } = await loadDepositBridge()
        const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
        const noToken = await factory.deploy(remoteChain, other.address, liquidity.address, owner.address, 1n, amount)
        await noToken.connect(owner).unpause()

        // Act / Assert
        await expect(noToken.connect(user).depositToRemote(qm65, randomDestPayload(), amount))
          .to.be.revertedWithCustomError(bridge, 'SafeERC20FailedOperation')
        expect(await noToken.nextBridgeToId()).to.equal(0n)
      })
      it('if the payload is encoded as an address', async () => {
        // Arrange: an address is right-aligned in its 32 bytes, a bytes20 is left-aligned
        const { bridge, token } = await loadDepositBridge()
        await expectMintToSucceed(token, owner, user, amount)
        await token.connect(user).approve(await bridge.getAddress(), amount)
        const data = ethers.concat([
          bridge.interface.getFunction('depositToRemote').selector,
          AbiCoder.defaultAbiCoder().encode(['bytes32', 'address', 'uint256'], [qm65, other.address, amount]),
        ])

        // Act / Assert
        await expect(user.sendTransaction({ to: await bridge.getAddress(), data })).to.revert(ethers)
        expect(await bridge.nextBridgeToId()).to.equal(0n)
        expect(await token.balanceOf(user.address)).to.equal(amount)
      })
      it('if called as LiquidityPoolBridge.bridgeToRemote', async () => {
        // Arrange
        const { bridge, token } = await loadDepositBridge()
        await expectMintToSucceed(token, owner, user, amount)
        await token.connect(user).approve(await bridge.getAddress(), amount)
        const legacy = await ethers.getContractFactory('LiquidityPoolBridge')
        const data = legacy.interface.encodeFunctionData('bridgeToRemote', [other.address, amount])

        // Act / Assert
        await expect(user.sendTransaction({ to: await bridge.getAddress(), data })).to.revert(ethers)
        expect(await bridge.nextBridgeToId()).to.equal(0n)
        expect(await token.balanceOf(user.address)).to.equal(amount)
      })
      it('if sent ether', async () => {
        const { bridge } = await loadDepositBridge()
        await expect(user.sendTransaction({ to: await bridge.getAddress(), value: 1n })).to.revert(ethers)
      })
    })
  })
})
