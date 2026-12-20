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
# Non-exported. Record bounded arguments of outer commands, never CLI descendants.
__rp_args() {
  local verb=$1 arg frame=''
  shift
  for arg in "${@:1:32}"; do
    if [[ ${#arg} -le 512 && $arg =~ ^[a-zA-Z0-9_./-]+$ ]]; then
      frame+=$'\t'"$arg"
    else
      frame+=$'\t?'
    fi
  done
  if (( $# > 32 )); then frame+=$'\t?'; fi
  printf '\036%s\t%s%s\037' "$RP_TRIAL_SHELL_ID" "$verb" "$frame" >&9 || :
}
git() {
  __rp_args git "$@"
  command git "$@"
}
cat() {
  __rp_args cat "$@"
  command cat "$@"
}
trap '__rp_step "$?" 0 "${PIPESTATUS[*]}" ""' EXIT
trap '__rp_step "$?" "$LINENO" "${PIPESTATUS[*]}" "$BASH_COMMAND"' DEBUG
