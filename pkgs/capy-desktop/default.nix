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
  macVersion = "0.14.1";
  linuxVersion = "0.14.1";
  sources = {
    aarch64-darwin = rec {
      version = macVersion;
      url = "${base}/Capy-${version}-arm64.zip";
      hash = "sha512-ru1rGjoUVgN5l18wLVMSWKPjtWc11ellrAs88hwR3j146RrRwbV3mtXkIwsVDRdU31v9LJupunynIg46L83ugA==";
    };
    x86_64-darwin = rec {
      version = macVersion;
      url = "${base}/Capy-${version}-x64.zip";
      hash = "sha512-dMLvDtTe/yt2fPDO+MPLZLGG8WVyhP5+Cu6DK+pYipCt/qemZZfMRnWilshRW7/0FGSsoD/pgbpmzB/3A0ln3Q==";
    };
    x86_64-linux = rec {
      version = linuxVersion;
      url = "${base}/capy-${version}-x86_64.AppImage";
      hash = "sha512-G2nsdnVwjNnB3UsRKwjH34gJakJJ5PPpjZqcXNV1aDocvszaXV9J8v2tBFFSz3PUQN612LmkIu/QC7RU5mVaMg==";
    };
    aarch64-linux = rec {
      version = linuxVersion;
      url = "${base}/capy-${version}-arm64.AppImage";
      hash = "sha512-cAd1eKQ5ZaX8Zc507q2FayHhZmce/QpL2F1VRi+BhLMgrAkyOECGT56W5E+XAE5Ynf0bJrD3n8lAInNzE/O5HQ==";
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
