import { buildModule } from '@nomicfoundation/hardhat-ignition/modules'
import type { IgnitionModuleBuilder } from '@nomicfoundation/ignition-core'

const createLiquidityPoolDepositBridgeModule = (m: IgnitionModuleBuilder) => {
  // Retrieve parameters for the LiquidityPoolDepositBridge deployment
  const remoteChain = m.getParameter('remoteChain')
  const token = m.getParameter('token')
  const liquiditySource = m.getParameter('liquiditySource')
  const owner = m.getParameter('owner')
  const minBridgeAmount = m.getParameter('minBridgeAmount')
  const maxBridgeAmount = m.getParameter('maxBridgeAmount')

  // Deploy the LiquidityPoolDepositBridge contract with the specified parameters.
  // The owner is a constructor argument, so there is no ownership transfer and the
  // deployer never has owner rights. The contract starts paused: the owner unpauses it.
  const liquidityPoolDepositBridge = m.contract('LiquidityPoolDepositBridge', [
    remoteChain,
    token,
    liquiditySource,
    owner,
    minBridgeAmount,
    maxBridgeAmount,
  ])

  // Return the deployed deposit bridge contract as part of the module's output
  return { liquidityPoolDepositBridge }
}

export const LiquidityPoolDepositBridgeModule = buildModule('LiquidityPoolDepositBridge', createLiquidityPoolDepositBridgeModule)

export default LiquidityPoolDepositBridgeModule
