import { buildModule } from '@nomicfoundation/hardhat-ignition/modules'
import { expect } from 'chai'

import { createStakedXyoChainV3Module } from '../../ignition/modules/StakedXyoChainV3.js'
import { XyoChainRewardsModule } from '../../ignition/modules/XyoChainRewards.js'
import { deployStakedXyoChainV3 } from './helpers/index.js'
import { ethers, loadFixture } from './helpers/network.js'

describe('StakedXyoChainV3', () => {
  it('should deploy successfully and return correct initial values', async () => {
    const {
      chain,
      forkedAtBlockNumber,
      forkedAtHash,
      forkedChainId,
      minWithdrawalBlocks,
      rewards,
      token,
    } = await loadFixture(deployStakedXyoChainV3)

    expect(await chain.forkedChainId()).to.equal(forkedChainId)
    expect(await chain.forkedAtBlockNumber()).to.equal(forkedAtBlockNumber)
    expect(await chain.forkedAtHash()).to.equal(forkedAtHash)
    expect(await chain.rewardsContract()).to.equal(await rewards.getAddress())
    expect(await chain.stakingTokenAddress()).to.equal(await token.getAddress())
    expect(await chain.minWithdrawalBlocks()).to.equal(minWithdrawalBlocks)
  })

  it('should initialize with reward config accessible via the rewards contract', async () => {
    const {
      rewards,
      rewardConfig: {
        floorPlaces,
        genesisReward,
        initialReward,
        stepFactorDenominator,
        stepFactorNumerator,
        stepSize,
      },
    } = await loadFixture(deployStakedXyoChainV3)

    // Validate genesis reward (block 0)
    expect(await rewards.calcBlockReward(0)).to.equal(genesisReward)

    // Validate block reward after one step
    const expectedStep1 = ((initialReward * stepFactorNumerator) / stepFactorDenominator)
      - (((initialReward * stepFactorNumerator) / stepFactorDenominator)
        % 10n ** floorPlaces)

    expect(await rewards.calcBlockReward(stepSize)).to.equal(expectedStep1)
  })

  // indexers and clients built against StakedXyoChainV2 can read StakedXyoChainV3 unchanged;
  // V3 may only add backwards-compatible view methods while V2's deployed ABI stays frozen.
  const v3OnlyAbiEntries = [
    'function atRiskPendingByAddressStaked(address staked) view returns (uint256)',
    'function unlimitedStakerAddress() view returns (address)',
  ]

  it('preserves the StakedXyoChainV2 ABI with only expected V3 additions', async () => {
    const v2 = (await ethers.getContractFactory('StakedXyoChainV2')).interface
    const v3 = (await ethers.getContractFactory('StakedXyoChainV3')).interface
    expect([...v3.format()].sort()).to.deep.equal([...v2.format(), ...v3OnlyAbiEntries].sort())
  })

  it('preserves the AddressStakingV2 ABI from AddressStakingV3 with only expected V3 additions', async () => {
    const v2 = (await ethers.getContractFactory('AddressStakingV2')).interface
    const v3 = (await ethers.getContractFactory('AddressStakingV3')).interface
    expect([...v3.format()].sort()).to.deep.equal([...v2.format(), ...v3OnlyAbiEntries].sort())
  })

  // builds the ignition module graph only; nothing is deployed
  it('has an ignition module with the StakedXyoChainV2 parameters and argument order', () => {
    const root = buildModule('StakedXyoChainV3ModuleCheck', (m) => {
      const { rewards } = m.useModule(XyoChainRewardsModule)
      const { chain } = m.useModule(createStakedXyoChainV3Module(rewards))
      return { chain }
    })
    const { chain } = root.results
    expect(chain.contractName).to.equal('StakedXyoChainV3')
    expect(chain.id).to.equal('StakedXyoChainV3#StakedXyoChainV3')
    const args = (chain as unknown as { constructorArgs: ({ id?: string; name?: string })[] }).constructorArgs
    expect(args.map(arg => arg.name ?? arg.id)).to.deep.equal([
      'forkFromChainId',
      'forkFromLastBlockNumber',
      'forkFromLastHash',
      'XyoChainRewards#XyoChainRewards',
      'minWithdrawalBlocks',
      'stakingTokenAddress',
      'maxStakersPerAddress',
      'networkStakingAddress',
      'minStake',
    ])
  })
})
