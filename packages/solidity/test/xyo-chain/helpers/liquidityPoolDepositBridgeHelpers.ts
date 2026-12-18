import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/signers'
import { expect } from 'chai'
import { ethers } from 'ethers'

import type { BridgeableToken, LiquidityPoolDepositBridge } from '../../../typechain-types/index.js'
import { assertEx } from './guards.js'

/** An address prefix as the contract takes it: left-aligned ASCII text, zero-padded to 32 bytes */
export const toDestPrefix = (text: string) => ethers.zeroPadBytes(ethers.toUtf8Bytes(text), 32)

/** `qm65`, the ML-DSA-65 address prefix: `0x716d3635` followed by zeros */
export const MlDsa65DestPrefix = toDestPrefix('qm65')

/** 20 random, non-zero address bytes */
export const randomDestPayload = () => {
  const payload = ethers.randomBytes(20)
  payload[0] |= 1
  return ethers.hexlify(payload)
}

export const expectDepositToSucceed = async ({
  bridge, from, amount, token, destPrefix = MlDsa65DestPrefix, destPayload = randomDestPayload(),
}: {
  amount: bigint
  bridge: LiquidityPoolDepositBridge
  destPayload?: string
  destPrefix?: string
  from: HardhatEthersSigner
  token: BridgeableToken
}) => {
  const bridgeAddress = await bridge.getAddress()
  const liquiditySource = await bridge.liquiditySource()
  const previousBridgeToId = await bridge.nextBridgeToId()
  const expectedId = previousBridgeToId + 1n
  const initialBalance = await token.balanceOf(from.address)
  const initialLiquidityBalance = await token.balanceOf(liquiditySource)

  // Approve the bridge to spend tokens
  await token.connect(from).approve(bridgeAddress, amount)

  // Deposit to the remote chain
  const tx = await bridge.connect(from).depositToRemote(destPrefix, destPayload, amount)
  const receipt = assertEx(await tx.wait())

  // The bridge emits exactly one event for a deposit
  const bridgeLogs = receipt.logs.filter(log => log.address === bridgeAddress)
  expect(bridgeLogs.length).to.equal(1)
  const [log] = bridgeLogs
  const event = assertEx(bridge.interface.parseLog(log))
  expect(event.name).to.equal('DepositedToRemote')

  // test counter increment
  expect(await bridge.nextBridgeToId()).to.equal(expectedId)

  // test event args match expected values
  expect(event.args.id).to.equal(expectedId)
  expect(event.args.srcAddress).to.equal(from.address)
  expect(event.args.destPayload).to.equal(destPayload)
  expect(event.args.destPrefix).to.equal(destPrefix)
  expect(event.args.amount).to.equal(amount)
  expect(event.args.remoteChain).to.equal(await bridge.remoteChain())

  // test mapping entry matches expected values
  const newMapEntry = await bridge.deposits(expectedId)
  expect(newMapEntry.srcAddress).to.equal(from.address)
  expect(newMapEntry.destPrefix).to.equal(destPrefix)
  expect(newMapEntry.destPayload).to.equal(destPayload)
  expect(newMapEntry.amount).to.equal(amount)

  // test the tokens went from the sender straight to the liquidity source
  expect(await token.balanceOf(from.address)).to.equal(initialBalance - amount)
  expect(await token.balanceOf(liquiditySource)).to.equal(initialLiquidityBalance + amount)
  expect(await token.balanceOf(bridgeAddress)).to.equal(0n)
  expect(await token.allowance(from.address, bridgeAddress)).to.equal(0n)

  return {
    event, id: expectedId, log, receipt,
  }
}
