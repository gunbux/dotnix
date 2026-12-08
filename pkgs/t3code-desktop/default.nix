{
  lib,
  stdenv,
  fetchurl,
  fetchFromGitHub,
  electron_44-bin,
  callPackage,
  nodejs_26,
  upstreamT3code,
  upstreamDesktop,
}: let
  # Keep the release's Electron major and use its latest stable release.
  electronVersion = "44.12.2";
  electronPlatforms = {
    x86_64-linux = {
      target = "linux-x64";
      hash = "sha256-TNDzrnocld3gMgaBYoAjgE9Wvu1bfRCcWGlk4mfcmTY=";
    };
    aarch64-linux = {
      target = "linux-arm64";
      hash = "sha256-kJ6yODgbGTwkk/lGmJ1in540lv+/soEUu8YrCiVGFp0=";
    };
    aarch64-darwin = {
      target = "darwin-arm64";
      hash = "sha256-Wk3G3pVN12cEgVm4NprrVk4/41/7aI0DIAlNeRoNGHw=";
    };
  };
  electronPlatform = electronPlatforms.${stdenv.hostPlatform.system};
  electron = electron_44-bin.overrideAttrs {
    version = electronVersion;
    src = fetchurl {
      url = "https://github.com/electron/electron/releases/download/v${electronVersion}/electron-v${electronVersion}-${electronPlatform.target}.zip";
      inherit (electronPlatform) hash;
    };
  };

  pnpm = callPackage ./pnpm.nix {};
  base = upstreamT3code.unwrapped.override {
    electron_44 = electron;
    pnpm_11 = pnpm;
    nodejs_24 = nodejs_26;
  };
  version = "0.1.15";
  src = fetchFromGitHub {
    owner = "pingdotgg";
    repo = "t3code";
    tag = "v${version}";
    hash = "sha256-Xuey54cYbOaXg3RCbqgC+3+DKx/f56zhJ5CGxtPRR+I=";
  };
  # llm-agents still packages 0.1.14. All three native Cargo.lock files are
  # unchanged in 0.1.15, so their existing cargoDeps remain valid.
  helpers =
    lib.genAttrs ["resourceMonitor" "hyprlandSnapShot" "kdeSnapShot"]
    (name: base.${name}.overrideAttrs {inherit version src;});
  helperNames = ["resourceMonitor"] ++ lib.optionals stdenv.hostPlatform.isLinux ["hyprlandSnapShot" "kdeSnapShot"];
  # The release manifest uses a catalog entry missing from its lockfile.
  # Match its already locked version without changing the dependency graph.
  fixUndiciManifest = ''
    substituteInPlace apps/server/package.json \
      --replace-fail '"undici": "catalog:"' '"undici": "8.12.4"'
  '';

  unwrapped = base.overrideAttrs (previous:
    assert lib.assertMsg (base.version == "0.1.14") "Remove the T3 0.1.15 source override when llm-agents catches up";
    assert builtins.all (name: lib.hasInfix (builtins.unsafeDiscardStringContext (toString base.${name})) previous.installPhase) helperNames; {
      inherit version src;
      pnpmDeps = previous.pnpmDeps.overrideAttrs (deps: {
        inherit version src;
        outputHash = "sha256-x8MQU193jajSmx6WjkiFnVjX7JNHQsqX02DTTE8OJMc=";
        postPatch = (deps.postPatch or "") + fixUndiciManifest;
      });
      postPatch = previous.postPatch + fixUndiciManifest;
      preBuild = lib.replaceStrings [base.version] [version] previous.preBuild;
      installPhase =
        lib.replaceStrings
        (map (name: builtins.unsafeDiscardStringContext (toString base.${name})) helperNames)
        (map (name: toString helpers.${name}) helperNames)
        (builtins.appendContext
          (builtins.unsafeDiscardStringContext previous.installPhase)
          (builtins.removeAttrs
            (builtins.getContext previous.installPhase)
            (map (name: builtins.unsafeDiscardStringContext base.${name}.drvPath) helperNames)));
      passthru = previous.passthru // helpers;
      meta = previous.meta // {changelog = "https://github.com/pingdotgg/t3code/releases/tag/v${version}";};
      env = previous.env // {T3CODE_CLERK_JWT_TEMPLATE = "t3-relay";};
      # Chromium draws Electron's native menus on Linux with tall fixed rows.
      # The web UI's in-page menu matches the app theme instead.
      patches =
        (previous.patches or [])
        ++ lib.optionals stdenv.hostPlatform.isLinux [./in-page-context-menus.patch];
    });
  t3code = (upstreamT3code.override {t3code-unwrapped = unwrapped;}).overrideAttrs (previous:
    assert lib.hasInfix "--inherit-argv0" previous.installPhase; {
      installPhase =
        lib.replaceStrings
        ["--inherit-argv0"]
        [''--set T3CODE_DESKTOP_LAUNCHER_PATH "$desktop/bin/t3code-desktop" --inherit-argv0'']
        previous.installPhase;
    });
in
  (upstreamDesktop.override {inherit t3code;}).overrideAttrs (previous: {
    passthru = previous.passthru // {inherit t3code;};
  })
