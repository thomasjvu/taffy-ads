/**
 * SQLite AdsStore — single-node default with real transactions.
 * Dependency: better-sqlite3 (optional peer; required when STORE_ADAPTER=sqlite)
 */
import { advertiserMethods } from './sqlite/advertisers.js'
import { createBilling } from './sqlite/billing.js'
import { openContext } from './sqlite/db.js'
import { eventMethods } from './sqlite/events.js'
import { inventoryMethods } from './sqlite/inventory.js'
import { publisherMethods } from './sqlite/publishers.js'
import { createRecords } from './sqlite/records.js'
import { statsMethods } from './sqlite/stats.js'
import type { AdsStore } from './types.js'

export function createSqliteAdsStore(dbPath: string): AdsStore {
  const context = openContext(dbPath)
  const records = createRecords(context)
  const billing = createBilling(context, records)
  return {
    ...advertiserMethods(context, records),
    ...inventoryMethods(context, records),
    ...eventMethods(context, records, billing),
    ...statsMethods(context),
    ...publisherMethods(context, records),
    async ping() {
      context.prep('SELECT 1').get()
    },
    async close() {
      context.db.close()
    },
  }
}
