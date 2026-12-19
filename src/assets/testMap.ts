import { createCampaignLevels } from '../levels/campaignLevels';
import { LevelMap } from '../types';

/** Backwards-compatible helper returning Campaign Sector 01 */
export function createPhobosTestMap(): LevelMap {
  return createCampaignLevels()[0];
}
