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
  macVersion = "0.12.0";
  linuxVersion = "0.12.0";
  sources = {
    aarch64-darwin = rec {
      version = macVersion;
      url = "${base}/Capy-${version}-arm64.zip";
      hash = "sha512-97S3asSbG/Cq6BJfjgPI0K0Vh13OmYL/DunVjRpo78mzve0hwQLPuXo4H2g4xzlK7vjuHWdLpvBGWSK2S+oPyQ==";
    };
    x86_64-darwin = rec {
      version = macVersion;
      url = "${base}/Capy-${version}-x64.zip";
      hash = "sha512-Gfuq5/ACFm6ZLZ2lSfO2E4K5eZj20sT3mNfqf4ZwZAT3P5+lzBhhFuN+iF8hsB3ay7xf8GTBxTE/SfppYZuAJg==";
    };
    x86_64-linux = rec {
      version = linuxVersion;
      url = "${base}/capy-${version}-x86_64.AppImage";
      hash = "sha512-sFZYIDqaxuhzq5BOZ4x8wBlJGfTMQ5KJpbFY9pk/xyqxb5zXWzGkLwhp2xvhXO5oM4n4ibHFBUYMV8gmPPD+8g==";
    };
    aarch64-linux = rec {
      version = linuxVersion;
      url = "${base}/capy-${version}-arm64.AppImage";
      hash = "sha512-/annczXplaImbjTbz4G03Wbfg4jSzs70dsvL5hEjpVK1JGKjTs3+ZTGi2vsCPyKZq5Slue+525bO5vcg/1GEJw==";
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
