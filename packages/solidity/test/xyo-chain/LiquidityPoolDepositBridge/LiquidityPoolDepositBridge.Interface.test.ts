import { expect } from 'chai'

import { ethers } from '../helpers/network.js'

describe('LiquidityPoolDepositBridge.Interface', () => {
  describe('interface', () => {
    const functionNames = async (stateMutabilities: string[]) => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      const names: string[] = []
      factory.interface.forEachFunction((fragment) => {
        if (stateMutabilities.includes(fragment.stateMutability)) names.push(fragment.format('sighash'))
      })
      return [...names].sort()
    }

    // A function added to the contract, a payout above all, has to be added here too
    it('should have deposits and owner controls as its only state-changing functions', async () => {
      expect(await functionNames(['nonpayable', 'payable'])).to.deep.equal([
        'acceptOwnership()',
        'allowDestPrefix(bytes32)',
        'depositToRemote(bytes32,bytes20,uint256)',
        'pause()',
        'removeDestPrefix(bytes32)',
        'retire()',
        'setMaxBridgeAmount(uint256)',
        'setMinBridgeAmount(uint256)',
        'transferOwnership(address)',
        'unpause()',
      ])
    })
    it('should have the expected read-only functions', async () => {
      expect(await functionNames(['view', 'pure'])).to.deep.equal([
        'ML_DSA_65_DEST_PREFIX()',
        'allowedDestPrefixes()',
        'deposits(uint256)',
        'isDestPrefixAllowed(bytes32)',
        'liquiditySource()',
        'maxBridgeAmount()',
        'minBridgeAmount()',
        'nextBridgeToId()',
        'owner()',
        'paused()',
        'pendingOwner()',
        'remoteChain()',
        'renounceOwnership()',
        'retired()',
        'token()',
      ])
    })
    it('should have no fallback or receive function', async () => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      expect(factory.interface.fallback).to.equal(null)
      expect(factory.interface.receive).to.equal(false)
    })
    it('should share no function with LiquidityPoolBridge that moves tokens', async () => {
      const factory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
      for (const legacyFunction of ['bridgeToRemote', 'bridgeFromRemote']) {
        expect(factory.interface.hasFunction(legacyFunction)).to.equal(false)
      }
    })
  })
})
