import { expect } from 'chai'

import { deployAddressStakingV3 } from '../helpers/index.js'
import { loadFixture } from '../helpers/network.js'

describe('AddressStakingV3.TransferStake', () => {
  describe('stakingTokenAddress', () => {
    it('should return staking token address', async () => {
      const { staking, token } = await loadFixture(deployAddressStakingV3)
      const tokenAddress = await token.getAddress()
      const stakingTokenAddress = await staking.stakingTokenAddress()
      expect(stakingTokenAddress).to.equal(tokenAddress)
    })
  })
})
