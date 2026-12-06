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
  version = "0.11.0";
  base = "https://downloads.capy.ai/stable";
  # sha512 values from latest-mac.yml, latest-linux.yml and latest-linux-arm64.yml.
  sources = {
    aarch64-darwin = {
      url = "${base}/Capy-${version}-arm64.zip";
      hash = "sha512-WCh/FN4qLlG6k3X3ao6IUo3/E2xiMr1cY8q52G29nuiwDAa+hrH9Renj1qiFyvL3fOpErwrxhyFyPIcE57ucKw==";
    };
    x86_64-darwin = {
      url = "${base}/Capy-${version}-x64.zip";
      hash = "sha512-sRhXKbu2Yu8+ZoKitQRmSrkviZLUUWobM085n0TBKiyyo9c5Zn1Pami4QUT/3UdbPhQ3EiltY8O1c2UGZOeikg==";
    };
    x86_64-linux = {
      url = "${base}/capy-${version}-x86_64.AppImage";
      hash = "sha512-3e2ILX8D+ZPTyVuaQhZNFxkpMK50bI/BUCeFZ37bSweAaJ47KS7nhBdlZcwLvHGhLgBWNEjdDJdNOYhT0pbTtg==";
    };
    aarch64-linux = {
      url = "${base}/capy-${version}-arm64.AppImage";
      hash = "sha512-vOxx877itQgDR6LL01Hh2lejRNwmTRirO6kNffq1DrgSUbd8PYM6VyaDIFp6MSkhIo1vOayQL7NYi23vg6gGbg==";
    };
  };
  system = stdenvNoCC.hostPlatform.system;
  src = fetchurl (sources.${system} or (throw "capy-desktop: unsupported system ${system}"));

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
