# Observe the outer Bash script only. The host projects frames before persistence.
unset BASH_ENV
exec 9>&2
export RP_TRIAL_STEP=0
__rp_step() {
  export RP_TRIAL_STEP=$((RP_TRIAL_STEP+1))
  export GIT_TRACE2_PARENT_SID="step-$RP_TRIAL_STEP"
  local command=${4%%$'\n'*}
  printf '\036%s\t%s\t%s\t%s\t@time\t%s\t@cwd\t%q\t%s\037' "$RP_TRIAL_SHELL_ID" "$1" "$2" "$3" "$EPOCHREALTIME" "${PWD:0:512}" "${command:0:2048}" >&9 || :
}
# Non-exported: do not instrument Git children of the CLI or interpolate Bash source.
git() {
  local arg frame=''
  for arg in "${@:1:28}"; do
    if [[ $arg =~ ^[a-zA-Z0-9_./-]{1,128}$ ]]; then
      frame+=$'\t'"$arg"
    else
      frame+=$'\t?'
    fi
  done
  printf '\036%s\tgit%s\037' "$RP_TRIAL_SHELL_ID" "$frame" >&9 || :
  GIT_TRACE2_EVENT=0 command git "$@"
}
trap '__rp_step "$?" 0 "${PIPESTATUS[*]}" ""' EXIT
trap '__rp_step "$?" "$LINENO" "${PIPESTATUS[*]}" "$BASH_COMMAND"' DEBUG
