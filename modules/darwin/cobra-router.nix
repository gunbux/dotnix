# Keep the Greptile Cobra router off until further notice.
#
# MDM installs one router daemon per local account
# (/Library/LaunchDaemons/com.greptile.cobra-router.<uid>.plist). Every router
# listens on the same port, 127.0.0.1:26272. When another account's router
# took the port, it rejected this user's X-Router-Key, and Claude Code and
# Codex failed with 401 Unauthorized.
#
# `launchctl disable` survives reboots and MDM reinstalling the plists. Run it
# before bootout so that KeepAlive cannot restart the daemon. The separate
# Cobra sessions daemon (com.greptile.cobra.*) is left alone.
#
# The router's MDM-managed Claude Code and Codex hooks
# ('/Library/Application Support/Greptile Cobra Router/model-hook') switch
# subagents to cheaper models. They run while the plist exists, even when the
# daemon is off. SUBAGENT_MODEL_POLICY=off makes them do nothing. Set it for
# GUI apps (launchd), login shells, and Claude Code's own settings.
#
# To turn the router back on, remove this module, then run
# `sudo launchctl enable system/com.greptile.cobra-router.<uid>` and
# `sudo launchctl bootstrap system /Library/LaunchDaemons/com.greptile.cobra-router.<uid>.plist`.
{config, ...}: {
  launchd.user.envVariables.SUBAGENT_MODEL_POLICY = "off";
  home-manager.users.${config.system.primaryUser} = {
    home.sessionVariables.SUBAGENT_MODEL_POLICY = "off";
    programs.claude-code.settings.env.SUBAGENT_MODEL_POLICY = "off";
  };

  system.activationScripts.postActivation.text = ''
    for plist in /Library/LaunchDaemons/com.greptile.cobra-router.*.plist; do
      [ -e "$plist" ] || continue
      label=$(/usr/bin/basename "$plist" .plist)
      /bin/launchctl disable "system/$label"
      /bin/launchctl bootout "system/$label" 2>/dev/null || true
    done
  '';
}
