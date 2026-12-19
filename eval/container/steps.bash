# Only the outer interactive task script is observed. Keep expanded values out of the trace.
unset BASH_ENV
exec 9>&2
__rp_step() {
  local command=${4%%$'\n'*}
  printf '\036%s\t%s\t%s\t%s\t%s\037' "$RP_TRIAL_SHELL_ID" "$1" "$2" "$3" "${command:0:2048}" >&9 || :
}
trap '__rp_step "$?" 0 "${PIPESTATUS[*]}" ""' EXIT
trap '__rp_step "$?" "$LINENO" "${PIPESTATUS[*]}" "$BASH_COMMAND"' DEBUG
