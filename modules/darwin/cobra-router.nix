# Keep the Greptile Cobra router on and point Claude Code and Codex at it.
#
# MDM installs one router daemon per local account
# (/Library/LaunchDaemons/com.greptile.cobra-router.<uid>.plist). At start,
# the router points Claude Code (env.ANTHROPIC_BASE_URL and an X-Router-Key
# header in ~/.claude/settings.json) and Codex (a model provider block in
# ~/.codex/config.toml) at itself on 127.0.0.1:26272. Home Manager merges its
# own settings into settings.json (mutableSettings in modules/home/ai.nix), so
# those router entries survive activation.
#
# This module used to disable the router. That left the router's entries in
# both files with nothing listening, and Claude Code and Codex failed until
# the entries were deleted by hand. Disabling also did not stick: MDM's
# package script re-enables and restarts the router.
#
# Activation re-enables this user's router, starts it if it is not loaded, and
# restarts it when either client file has lost its router entries, so that the
# router writes them again. Routers of other accounts are left alone.
#
# Every router listens on the same port. On a Mac with several accounts,
# another account's router can hold the port and reject this user's
# X-Router-Key, and Claude Code and Codex fail with 401 Unauthorized. That
# happened on 2026-12-30 (kelvin-test's router won the port). Activation now
# stops, disables and removes the router daemons of every other account, so
# only the primary user's router can bind. MDM (Iru) reinstalls the package
# about every 15 minutes and re-creates them; this only helps until then and
# at the next switch. Durable fix: no second local account, or a per-account
# port from Greptile.
#
# The router's MDM-managed Claude Code and Codex hooks
# ('/Library/Application Support/Greptile Cobra Router/model-hook') switch
# subagents to cheaper models. SUBAGENT_MODEL_POLICY=off makes them do
# nothing. Set it for GUI apps (launchd), login shells, and Claude Code's own
# settings.
{config, ...}: let
  user = config.system.primaryUser;
  home = config.users.users.${user}.home;
in {
  launchd.user.envVariables.SUBAGENT_MODEL_POLICY = "off";
  home-manager.users.${user} = {
    home.sessionVariables.SUBAGENT_MODEL_POLICY = "off";
    programs.claude-code.settings.env.SUBAGENT_MODEL_POLICY = "off";
  };

  system.activationScripts.postActivation.text = ''
    label="com.greptile.cobra-router.$(/usr/bin/id -u ${user})"
    plist="/Library/LaunchDaemons/$label.plist"
    if [ -e "$plist" ]; then
      /bin/launchctl enable "system/$label"
      if ! /bin/launchctl print "system/$label" >/dev/null 2>&1; then
        /bin/launchctl bootstrap system "$plist"
      elif ! /usr/bin/grep -q '127.0.0.1:26272' ${home}/.claude/settings.json 2>/dev/null \
        || ! /usr/bin/grep -q '^# Begin Greptile Cobra router' ${home}/.codex/config.toml 2>/dev/null; then
        /bin/launchctl kickstart -k "system/$label"
      fi
    else
      echo "warning: $plist is missing; MDM has not installed the Cobra router" >&2
    fi
  '';

  # Runs before Home Manager, whose activation can abort (App Management
  # permission check), so this cleanup is never skipped.
  system.activationScripts.preActivation.text = ''
    mine="/Library/LaunchDaemons/com.greptile.cobra-router.$(/usr/bin/id -u ${user}).plist"
    for other in /Library/LaunchDaemons/com.greptile.cobra-router.*.plist; do
      [ -e "$other" ] || continue
      [ "$other" = "$mine" ] && continue
      olabel="$(/usr/bin/basename "$other" .plist)"
      echo "removing other account's Cobra router $olabel (shares port 26272)" >&2
      /bin/launchctl bootout "system/$olabel" 2>/dev/null || true
      /bin/launchctl disable "system/$olabel" 2>/dev/null || true
      /bin/rm -f "$other"
    done
  '';
}
