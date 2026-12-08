# ops-status: the Mac-local half of an overview, as JSON on stdout.
# Wizards (path, stages done, pinned SHAs that don't resolve), login sessions
# with the command that renews each, and the user's open and review-requested PRs.
# Everything Capy can read itself (crew threads, asks, CI, findings) stays out.

state_dir="${XDG_STATE_HOME:-$HOME/.local/state}/wizards"
host="$(scutil --get LocalHostName 2>/dev/null || hostname -s)"

wizards() {
  local f name total done_file done_count next sha repo bad
  find "$HOME/repo"/*/logs "$HOME/wizards" "$HOME/.capy/drive"/*/handoffs \
    -name 'wizard*.sh' -type f 2>/dev/null | sort | while read -r f; do
    name="$(basename "$f" .sh)"
    total="$(grep -oE '^TOTAL_STAGES=[0-9]+' "$f" | tail -1 | cut -d= -f2)"
    done_file="$state_dir/$name.done"
    done_count=0
    [[ -f "$done_file" ]] && done_count="$(grep -c . "$done_file" || true)"
    # Forward stages follow the last TOTAL_STAGES= line; a --rollback branch sits before it.
    # Stages run in order, so the next one is the (done + 1)th.
    next="$(awk '/^[[:space:]]*TOTAL_STAGES=[0-9]+/ { n = 0; delete s; next }
      /^[[:space:]]*run_stage "/ { sub(/^[^"]*"/, ""); sub(/".*/, ""); s[++n] = $0 }
      END { if (k + 1 <= n) print s[k + 1] }' k="$done_count" "$f")"
    repo="$(git -C "$(dirname "$f")" rev-parse --show-toplevel 2>/dev/null || true)"
    bad=()
    if [[ -n "$repo" ]]; then
      while read -r sha; do
        git -C "$repo" cat-file -e "$sha^{commit}" 2>/dev/null || bad+=("$sha")
      done < <(grep -oE '\b[0-9a-f]{40}\b' "$f" | sort -u)
    fi
    jq -nc --arg path "$f" --arg name "$name" --arg host "$host" \
      --argjson total "${total:-0}" --argjson finished "$done_count" --arg next "$next" \
      --arg state "$done_file" '$ARGS.positional as $bad |
      {name: $name, path: $path, host: $host, stages_total: $total, stages_done: $finished,
       next_stage: (if $next == "" then null else $next end),
       complete: ($total > 0 and $finished >= $total), state_file: $state,
       unresolved_shas: $bad}' --args "${bad[@]}"
  done | jq -s .
}

session() {
  local name="$1" login="$2"; shift 2
  if "$@" >/dev/null 2>&1; then ok=true; else ok=false; fi
  jq -nc --arg name "$name" --arg login "$login" --argjson ok "$ok" \
    '{name: $name, ok: $ok, login: (if $ok then null else $login end)}'
}

sessions() {
  {
    session aws "aws sso login --sso-session greptile" aws sts get-caller-identity --profile greptile-prod-readonly
    session pup "pup auth login" sh -c 'pup auth status 2>/dev/null | jq -e .authenticated >/dev/null'
    session gh "gh auth login" gh auth status
    session infisical "infisical login" infisical user get token
  } | jq -s .
}

prs() {
  local q='.[] | {repo: .repository.nameWithOwner, number, title, url, isDraft, updatedAt}'
  jq -n --argjson authored "$(gh search prs --author=@me --state=open --limit 1000 --json repository,number,title,url,isDraft,updatedAt --jq "[$q]" 2>/dev/null || echo null)" \
    --argjson review "$(gh search prs --review-requested=@me --state=open --limit 1000 --json repository,number,title,url,isDraft,updatedAt --jq "[$q]" 2>/dev/null || echo null)" \
    '{authored: $authored, review_requested: $review}'
}

jq -n --arg host "$host" --arg at "$(date -u +%FT%TZ)" \
  --argjson wizards "$(wizards)" --argjson sessions "$(sessions)" --argjson prs "$(prs)" \
  '{host: $host, at: $at, wizards: $wizards, sessions: $sessions, prs: $prs}'
