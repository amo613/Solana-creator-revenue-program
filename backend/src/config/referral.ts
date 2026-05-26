// Referral program economics — see ReferralProgram.md §4.
//
// The referral is paid out of the platform's existing 2.5% presale cut
// (PRESALE_PLATFORM_SHARE_BPS in creator-market-v2/end_presale.rs). The hard cap
// of 250 bps (= the full platform cut) is the security boundary that makes the
// treasury un-drainable: per creator, payout <= what the treasury received from
// that creator's IPO. NEVER raise REFERRAL_MAX_BPS above 250.

export const REFERRAL_DEFAULT_BPS = 150; // 1.5% default referral rate
export const REFERRAL_MAX_BPS = 250; // 2.5% hard cap = platform's full presale cut

// Human-friendly share codes: Crockford-style base32 without ambiguous glyphs
// (no 0/O, 1/I/L, U) so codes are easy to read and dictate.
export const REFERRAL_CODE_LEN = 8;
export const REFERRAL_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
