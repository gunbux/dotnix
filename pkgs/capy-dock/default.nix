{
  lib,
  stdenvNoCC,
  fetchurl,
}:
# Capy's headless device daemon (`capy dock`). The release carries a manifest
# signed into the binary, and `capy dock` will not open thread terminals when
# any shipped file differs from it. So the files stay byte-for-byte: no
# patchelf, no strip, no shebang patching. On NixOS the glibc binary and its
# native addons load through nix-ld.
let
  version = "0.13.0";
  # From https://downloads.capy.ai/stable/dock/<version>/SHA256SUMS.
  targets = {
    aarch64-darwin = {
      target = "darwin-arm64";
      hash = "sha256-NLjhubhYPF4hAUsG9WmLfCcnTa2Ee/hFPUkK5Urbe2A=";
    };
    x86_64-darwin = {
      target = "darwin-x64";
      hash = "sha256-gOuOcj+aSZqk8968ABk3NPW9s6UQOVohqAIAO68txlI=";
    };
    aarch64-linux = {
      target = "linux-arm64";
      hash = "sha256-tfTS10515TP1KsclrCKL02V7ruhEq5AiP9MrC26f5Uc=";
    };
    x86_64-linux = {
      target = "linux-x64";
      hash = "sha256-t5e+myDS7ev/36uFuj9d4id3WPLzr4Cj1qZYKXClmhU=";
    };
  };
  platform =
    targets.${stdenvNoCC.hostPlatform.system}
    or (throw "capy-dock: unsupported system ${stdenvNoCC.hostPlatform.system}");
in
  stdenvNoCC.mkDerivation {
    pname = "capy-dock";
    inherit version;

    src = fetchurl {
      url = "https://downloads.capy.ai/stable/dock/${version}/capy-dock-${platform.target}.tar.gz";
      inherit (platform) hash;
    };

    sourceRoot = "capy-dock";
    dontConfigure = true;
    dontBuild = true;
    # Any change to the shipped files breaks the signed manifest (and the
    # macOS code signature).
    dontFixup = true;

    installPhase = ''
      runHook preInstall
      mkdir -p $out/lib/capy-dock $out/bin
      cp -a ./. $out/lib/capy-dock/
      ln -s $out/lib/capy-dock/bin/capy $out/bin/capy
      runHook postInstall
    '';

    meta = {
      description = "Capy Dock: runs Capy cloud-agent threads on this machine";
      homepage = "https://docs.capy.ai/dock";
      license = lib.licenses.unfree;
      mainProgram = "capy";
      platforms = builtins.attrNames targets;
      sourceProvenance = [lib.sourceTypes.binaryNativeCode];
    };
  }
