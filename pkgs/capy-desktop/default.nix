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
  macVersion = "0.13.1";
  linuxVersion = "0.13.1";
  sources = {
    aarch64-darwin = rec {
      version = macVersion;
      url = "${base}/Capy-${version}-arm64.zip";
      hash = "sha512-CA1dfkhJpK99UBeVfv9RMtptZydSYbNohnyBzM8oS2x7STNoakTcm7MWdNEmou5R4WWIMEziDgG0dEEUU69ifQ==";
    };
    x86_64-darwin = rec {
      version = macVersion;
      url = "${base}/Capy-${version}-x64.zip";
      hash = "sha512-S9SQKwdRid5wV/Vx1GrpI4qaqh426KZgDl8CvVYl0VE8ThezvdjhLV86gmoLX12C+iwxN7w1XdTG107GzA70AQ==";
    };
    x86_64-linux = rec {
      version = linuxVersion;
      url = "${base}/capy-${version}-x86_64.AppImage";
      hash = "sha512-SuJDr+XwlBlh7i2ss+r+dCUxfAWF8+eah1KAq3tu6WsgL2sDd3fyjKUKwOoboaI/w1MOsWegpCoJ2I9xqngngw==";
    };
    aarch64-linux = rec {
      version = linuxVersion;
      url = "${base}/capy-${version}-arm64.AppImage";
      hash = "sha512-Kj2bBjid56nMvd/FRzP8jjz9SfESIMBrMyp9uhRMRS1qtxNAA/KeAR8mCGnzC7JZAuQkVZUSghXUCPDJ4hvgBw==";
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
