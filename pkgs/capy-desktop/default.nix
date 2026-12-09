{
  lib,
  stdenvNoCC,
  fetchurl,
  appimageTools,
  unzip,
}:
# Capy's desktop app (Electron). Linux runs the official AppImage in an FHS
# environment; macOS installs the signed app bundle from the release zip. The
# files stay unmodified on both. Self-updates can't write to the Nix store, so
# bump the version and hashes here instead.
let
  pname = "capy-desktop";
  base = "https://downloads.capy.ai/stable";
  # Versions and sha512 values from latest-mac.yml, latest-linux.yml and
  # latest-linux-arm64.yml. Capy can publish Linux and macOS on different days.
  macVersion = "0.11.1";
  linuxVersion = "0.11.1";
  sources = {
    aarch64-darwin = rec {
      version = macVersion;
      url = "${base}/Capy-${version}-arm64.zip";
      hash = "sha512-cxhZay5SzX3ccNfUUk6FAB0Z4P6Eelxx1sl7KpQYKAXeA8qEQDKfc6CMiWOeUZEqw6caMooROIcI+WU5Ak1Dqw==";
    };
    x86_64-darwin = rec {
      version = macVersion;
      url = "${base}/Capy-${version}-x64.zip";
      hash = "sha512-gN8+QEjjIP6BwDn3tZ0uFkuKlpddU8FOlPD86b6IwxYtONXpk7IW1k2UaW81MHcpU1sEeNTJGWiWWRwwjYREWg==";
    };
    x86_64-linux = rec {
      version = linuxVersion;
      url = "${base}/capy-${version}-x86_64.AppImage";
      hash = "sha512-LQBwoRpZTH5fa1bdeWVTIwK5Ix9+GlsAd23l+TsU0SW2hKTWmD31Do/3dRY7hvEoIHx2Iw+5TU/vBLBIfms3Vg==";
    };
    aarch64-linux = rec {
      version = linuxVersion;
      url = "${base}/capy-${version}-arm64.AppImage";
      hash = "sha512-QhVdgXVdny5TX8I8zFk5t4iqjHe9xDL8wkixEMUgSJBDQcqv/fXlSbVhRpsapkF1EOEiiaUWSNKcw+ryLyCjjQ==";
    };
  };
  system = stdenvNoCC.hostPlatform.system;
  source = sources.${system} or (throw "capy-desktop: unsupported system ${system}");
  inherit (source) version;
  src = fetchurl {inherit (source) url hash;};

  meta = {
    description = "Capy desktop app: runs Capy cloud-agent threads on this machine";
    homepage = "https://capy.ai";
    license = lib.licenses.unfree;
    # `capy` is the Dock CLI (pkgs/capy-dock).
    mainProgram = "capy-desktop";
    platforms = builtins.attrNames sources;
    sourceProvenance = [lib.sourceTypes.binaryNativeCode];
  };

  linux = let
    contents = appimageTools.extract {inherit pname version src;};
  in
    appimageTools.wrapType2 {
      inherit pname version src meta;
      extraInstallCommands = ''
        desktop=$(echo ${contents}/*.desktop)
        install -m 444 -D "$desktop" $out/share/applications/capy.desktop
        sed -i 's|^Exec=[^ ]*|Exec=capy-desktop|' $out/share/applications/capy.desktop
        if [ -d ${contents}/usr/share/icons ]; then
          cp -r ${contents}/usr/share/icons $out/share/
        fi
      '';
    };

  darwin = stdenvNoCC.mkDerivation {
    inherit pname version src meta;
    nativeBuildInputs = [unzip];
    sourceRoot = ".";
    dontConfigure = true;
    dontBuild = true;
    # Keep the code signature intact.
    dontFixup = true;
    installPhase = ''
      runHook preInstall
      mkdir -p $out/Applications $out/bin
      cp -a Capy.app $out/Applications/
      ln -s $out/Applications/Capy.app/Contents/MacOS/Capy $out/bin/capy-desktop
      runHook postInstall
    '';
  };
in
  if stdenvNoCC.hostPlatform.isDarwin
  then darwin
  else linux
