import FS from 'node:fs'
import { fileURLToPath } from 'node:url'

import { expect } from 'chai'
import { network } from 'hardhat'

import { LiquidityPoolDepositBridgeModule } from '../../../ignition/modules/LiquidityPoolDepositBridge.js'
import { MlDsa65DestPrefix } from '../helpers/index.js'
import { ethers } from '../helpers/network.js'

describe('LiquidityPoolDepositBridge.Ignition', () => {
  const parametersPath = fileURLToPath(new URL('../../../ignition/params.hardhat.json', import.meta.url))

  const readParameters = () => {
    const all = JSON.parse(FS.readFileSync(parametersPath, 'utf8')) as Record<string, Record<string, string>>
    const {
      liquiditySource, maxBridgeAmount, minBridgeAmount, owner, remoteChain, token,
    } = all.LiquidityPoolDepositBridge
    // Ignition parameter files write a bigint as a string ending in `n`
    const toBigInt = (value: string) => BigInt(value.slice(0, -1))
    return {
      liquiditySource, maxBridgeAmount: toBigInt(maxBridgeAmount), minBridgeAmount: toBigInt(minBridgeAmount), owner, remoteChain, token,
    }
  }

  // builds the ignition module graph only; nothing is deployed
  it('has an ignition module with the constructor argument order', () => {
    const { liquidityPoolDepositBridge } = LiquidityPoolDepositBridgeModule.results
    expect(liquidityPoolDepositBridge.contractName).to.equal('LiquidityPoolDepositBridge')
    expect(liquidityPoolDepositBridge.id).to.equal('LiquidityPoolDepositBridge#LiquidityPoolDepositBridge')
    const args = (liquidityPoolDepositBridge as unknown as { constructorArgs: ({ name?: string })[] }).constructorArgs
    expect(args.map(arg => arg.name)).to.deep.equal([
      'remoteChain',
      'token',
      'liquiditySource',
      'owner',
      'minBridgeAmount',
      'maxBridgeAmount',
    ])
    // the deployment is the only step: no ownership transfer, no unpause
    expect(LiquidityPoolDepositBridgeModule.futures.size).to.equal(1)
  })

  it('deploys with the hardhat parameters, paused and owned by the configured owner', async () => {
    // Arrange
    const { ignition } = await network.getOrCreate()
    const parameters = readParameters()
    const [deployer] = await ethers.getSigners()
    expect(parameters.owner).not.to.equal(deployer.address)

    // Act
    const { liquidityPoolDepositBridge } = await ignition.deploy(LiquidityPoolDepositBridgeModule, { parameters: parametersPath })
    const bridge = await ethers.getContractAt('LiquidityPoolDepositBridge', await liquidityPoolDepositBridge.getAddress())

    // Assert
    expect(await bridge.remoteChain()).to.equal(parameters.remoteChain)
    expect(await bridge.token()).to.equal(parameters.token)
    expect(await bridge.liquiditySource()).to.equal(parameters.liquiditySource)
    expect(await bridge.owner()).to.equal(parameters.owner)
    expect(await bridge.minBridgeAmount()).to.equal(parameters.minBridgeAmount)
    expect(await bridge.maxBridgeAmount()).to.equal(parameters.maxBridgeAmount)
    expect(await bridge.paused()).to.equal(true)
    expect(await bridge.retired()).to.equal(false)
    expect(await bridge.nextBridgeToId()).to.equal(0n)
    expect([...await bridge.allowedDestPrefixes()]).to.deep.equal([MlDsa65DestPrefix])

    // only the configured owner, not the deployer, can unpause
    await expect(bridge.connect(deployer).unpause()).to.be.revertedWithCustomError(bridge, 'OwnableUnauthorizedAccount')
    await bridge.connect(await ethers.getSigner(parameters.owner)).unpause()
    expect(await bridge.paused()).to.equal(false)
  })
})
