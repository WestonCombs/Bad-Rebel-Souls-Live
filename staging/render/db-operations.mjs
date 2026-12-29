// Staging database boundary. Both statements are fixed; no raw SQL is accepted from callers.
export const bookingStatement='SELECT brs_booking_live_v1.booking_api($1::text,$2::jsonb) AS result';
export const nonceStatement='SELECT brs_https_replay_v1.claim_nonce($1::uuid,$2::bigint) AS claimed';

export function connectOperations(client) {
  return {
    async execute(action,data) {
      const [row]=await client.unsafe(bookingStatement,[action,JSON.stringify(data)],{prepare:false});
      return row?.result;
    },
    async claimNonce(nonce,expires) {
      const [row]=await client.unsafe(nonceStatement,[nonce,expires],{prepare:false});
      return row?.claimed===true;
    }
  };
}
