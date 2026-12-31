// Which paper trades to make. Only the server of the alerts engine reads this file, so it never becomes part of the public pages.
import type {Plan} from './paper';

/** What to trade on which day. A day that has begun is never changed here, so that the record stays honest. Stop and target are in % of the entry:
 *  '2027-01-04': [{symbol: 'INFY', side: 'buy'}, {symbol: 'ITC', side: 'sell', stop: 1, target: 2}], */
export const Plans: Record<string, Plan[]> = {};
