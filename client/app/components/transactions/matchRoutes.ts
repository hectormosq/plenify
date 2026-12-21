export const MATCHES_TO_REVIEW_FILTER = "matches-to-review";

export const MATCHES_TO_REVIEW_HREF = `/transaction-list?filter=${MATCHES_TO_REVIEW_FILTER}`;

export const matchDecisionHref = (transactionId: string) =>
  `/transaction-list?match=${encodeURIComponent(transactionId)}`;
