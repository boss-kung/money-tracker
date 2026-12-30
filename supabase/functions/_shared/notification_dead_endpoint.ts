type DeviceClient = {
  // deno-lint-ignore no-explicit-any
  from: (table: string) => any
}

export function isGoneError(error: unknown): boolean {
  return (error as { gone?: boolean } | null)?.gone === true
}

/**
 * Stop sending to a push subscription the push service says is gone. Matching
 * the endpoint keeps a device that registered again meanwhile switched on; the
 * app turns the row back on when it registers its next subscription.
 */
export async function disableDeadEndpoint(client: DeviceClient, installId: string, endpoint: string): Promise<void> {
  const { error } = await client.from('mt_notification_devices')
    .update({ enabled: false })
    .eq('install_id', installId)
    .eq('push_subscription->>endpoint', endpoint)
  if (error) console.warn('disable dead push endpoint failed', error.message)
}
