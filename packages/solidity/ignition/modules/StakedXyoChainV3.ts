import { buildModule } from '@nomicfoundation/hardhat-ignition/modules'
import type { ContractFuture, IgnitionModuleBuilder } from '@nomicfoundation/ignition-core'

/**
 * Returns a function that builds the StakedXyoChainV3 contract with injected rewards contract address.
 * Same parameters and constructor shape as StakedXyoChainV2.
 */
export const createStakedXyoChainV3Module
  = (
    rewardsContract: ContractFuture<'XyoChainRewards'>,
  ) => {
    return buildModule('StakedXyoChainV3', (m: IgnitionModuleBuilder) => {
      const forkFromChainId = m.getParameter('forkFromChainId')
      const forkFromLastBlockNumber = m.getParameter('forkFromLastBlockNumber')
      const forkFromLastHash = m.getParameter('forkFromLastHash')
      const maxStakersPerAddress = m.getParameter('maxStakersPerAddress')
      const minStake = m.getParameter('minStake')
      const minWithdrawalBlocks = m.getParameter('minWithdrawalBlocks')
      const stakingTokenAddress = m.getParameter('stakingTokenAddress')
      const unlimitedStakerAddress = m.getParameter('networkStakingAddress')

      const chain = m.contract('StakedXyoChainV3', [
        forkFromChainId,
        forkFromLastBlockNumber,
        forkFromLastHash,
        rewardsContract,
        minWithdrawalBlocks,
        stakingTokenAddress,
        maxStakersPerAddress,
        unlimitedStakerAddress,
        minStake,
      ])

      return { chain }
    })
  }
