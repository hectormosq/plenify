export interface DevCheckout {
  branch: string;
  commit: string;
  commitsBehindMain: number;
}

export function describeCheckout({ branch, commit, commitsBehindMain }: DevCheckout): string {
  const place = `${branch || "detached"} @ ${commit}`;
  return commitsBehindMain > 0 ? `${place} · ${commitsBehindMain} behind main` : place;
}
