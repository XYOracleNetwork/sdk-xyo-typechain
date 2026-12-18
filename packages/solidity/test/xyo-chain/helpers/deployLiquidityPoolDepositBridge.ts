import { getAddress } from 'ethers'

import { deployTestERC20 } from './deployTestERC20.js'
import { ethers, loadFixture } from './network.js'

export const DefaultMinDepositAmount = ethers.parseUnits('1000', 18)
export const DefaultMaxDepositAmount = ethers.parseUnits('1000000000', 18)

export interface DeployLiquidityPoolDepositBridgeOptions {
  /** The account deposits are transferred to; defaults to the third signer, as for LiquidityPoolBridge */
  liquiditySource?: string
  /** The maximum deposit; defaults to a large value */
  maxBridgeAmount?: bigint
  /** The minimum deposit; defaults to a small non-zero value */
  minBridgeAmount?: bigint
  /** The owner, set in the constructor; defaults to the deployer (first signer) */
  owner?: string
  /** The address of the remote chain; defaults to a dummy address */
  remoteChain?: string
  /** The contract starts paused; unpause it after deployment so deposits work. Defaults to true */
  unpause?: boolean
}

/**
 * Deploys a LiquidityPoolDepositBridge contract, providing defaults for optional parameters.
 * @param token The address of the token to be bridged
 * @param options Overrides for the constructor arguments, and whether to unpause
 * @returns An object containing the deployed bridge contract
 */
export const deployLiquidityPoolDepositBridge = async (
  token: string,
  options: DeployLiquidityPoolDepositBridgeOptions = {},
) => {
  const [deployer, _, defaultLiquiditySource] = await ethers.getSigners()
  const {
    liquiditySource = defaultLiquiditySource.address,
    maxBridgeAmount = DefaultMaxDepositAmount,
    minBridgeAmount = DefaultMinDepositAmount,
    owner = deployer.address,
    remoteChain = getAddress('0x0000000000000000000000000000000000000001'),
    unpause = true,
  } = options

  // Deploy a LiquidityPoolDepositBridge
  const LiquidityPoolDepositBridgeFactory = await ethers.getContractFactory('LiquidityPoolDepositBridge')
  const bridge = await LiquidityPoolDepositBridgeFactory.deploy(remoteChain, token, liquiditySource, owner, minBridgeAmount, maxBridgeAmount)

  // Ensure deployment is finalized before any follow-up actions
  await bridge.waitForDeployment()

  // The contract starts paused; only the owner can unpause it
  if (unpause) {
    const unpauseTx = await bridge.connect(await ethers.getSigner(owner)).unpause()
    await unpauseTx.wait()
  }

  return { bridge }
}

/**
 * Loads the test token and a LiquidityPoolDepositBridge for it as fixtures.
 * @param options Overrides for the constructor arguments, and whether to unpause
 * @returns An object containing the deployed bridge and token contracts
 */
export const loadDepositBridge = async (options: DeployLiquidityPoolDepositBridgeOptions = {}) => {
  const { token } = await loadFixture(deployTestERC20)
  const tokenAddress = await token.getAddress()
  const fixture = () => deployLiquidityPoolDepositBridge(tokenAddress, options)
  const { bridge } = await loadFixture(fixture)
  return { bridge, token }
}
