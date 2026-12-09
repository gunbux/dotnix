{
  lib,
  stdenv,
  fetchurl,
  upstreamDevin,
}: let
  sources = lib.importJSON ./sources.json;
  source = sources.${stdenv.hostPlatform.system};
  # 3.17 no longer ships the language server that nixpkgs' recipe copies
  # back after patchelf. A recipe without this line is left unchanged.
  languageServerCopy = ''cp ./resources/app/extensions/windsurf/bin/language_server_linux_x64 "$out/lib/devin-desktop/resources/app/extensions/windsurf/bin/language_server_linux_x64"'';
in
  # Keep nixpkgs' binary patching while replacing its unavailable release.
  upstreamDevin.overrideAttrs (previous:
    assert previous.passthru.vscodeVersion == source.vscodeVersion; {
      inherit (source) version;
      src = fetchurl {inherit (source) url hash;};
      postFixup = builtins.replaceStrings [languageServerCopy] [""] (previous.postFixup or "");
    })
