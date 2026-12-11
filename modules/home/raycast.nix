# Raycast is the macOS counterpart of Vicinae (modules/home/vicinae.nix); the app
# comes from the Homebrew cask in modules/darwin/workstation.nix.
# Raycast keeps most settings (extensions, per-command hotkeys) in an encrypted
# database, so only the plist keys are managed here. Per-command hotkeys are
# recorded in Raycast's settings.
{lib, ...}: {
  targets.darwin.defaults."com.raycast.macos" = {
    # Cmd+Space sits where Super+Space (Mod+Space in niri) is on Linux.
    raycastGlobalHotkey = "Command-49";
    raycastShouldFollowSystemAppearance = true;
    onboardingCompleted = true;
    onboarding_setupHotkey = true;
  };

  # Free Cmd+Space by disabling Spotlight's hotkey (symbolic hotkey 64).
  # -dict-add merges, so other system shortcuts are left alone.
  home.activation.disableSpotlightHotkey = lib.hm.dag.entryAfter ["setDarwinDefaults"] ''
    run /usr/bin/defaults write com.apple.symbolichotkeys AppleSymbolicHotKeys -dict-add 64 \
      '<dict><key>enabled</key><false/><key>value</key><dict><key>parameters</key><array><integer>32</integer><integer>49</integer><integer>1048576</integer></array><key>type</key><string>standard</string></dict></dict>'
    run /System/Library/PrivateFrameworks/SystemAdministration.framework/Resources/activateSettings -u
  '';

  launchd.agents.raycast = {
    enable = true;
    config = {
      Program = "/Applications/Raycast.app/Contents/MacOS/Raycast";
      RunAtLoad = true;
      KeepAlive.Crashed = true;
      ProcessType = "Interactive";
    };
  };
}
