# 💤 LazyVim

A starter template for [LazyVim](https://github.com/LazyVim/LazyVim).
Refer to the [documentation](https://lazyvim.github.io/installation) to get started.

Home Manager loads its provider bootstrap before this configuration with
`programs.neovim.sideloadInitLua`. Python and Ruby hosts come from Nix; unused
Node and Perl hosts are explicitly disabled by that bootstrap.

WakaTime (`vim-wakatime`) sends heartbeats to Wakapi. Home Manager writes
`~/.wakatime.cfg` read-only from `modules/home/wakatime.nix`. The file holds no key:
wakatime-cli reads it through `api_key_vault_cmd` (a sops secret on Linux, the
Keychain on macOS). No key belongs in this repository.

Snacks image previews use ImageMagick from Neovim's Nix runtime dependencies and
Ghostty from the macOS application bundle. Open Neovim in Ghostty for image support.
Additional document parsers install on first startup. Nix supplies `tectonic` for
LaTeX math and `mmdc` for Mermaid diagrams. On macOS, Mermaid uses the installed
Google Chrome application; on Linux it uses Nix's Chromium. Tectonic may download
its TeX bundle when first rendering a formula. The current nvim-treesitter release
does not include a Norg parser, so Snacks can report that optional document format
as unavailable.

Run `:checkhealth` inside a terminal after startup. Headless checks cannot verify
terminal graphics or UI components such as the dashboard and notifier. An available
newer Neovim patch release is informational; updating the shared Nix pin is a separate
dependency change.

Markdown, Vimwiki and Avante buffers render in place with render-markdown.nvim.

CodeSnap uses its v2 configuration and prebuilt generator. In Visual mode,
`<leader>ss` copies an image to the clipboard and `<leader>sa` copies ASCII text.
On macOS, Neovim's Nix wrapper supplies PCRE2 through `DYLD_FALLBACK_LIBRARY_PATH`
because the upstream generator links to a Homebrew library path. Apply the Home
Manager configuration and restart Neovim for wrapper changes to take effect.
