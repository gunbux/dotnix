# Git Configuration
# TODO: Add signing
{
  lib,
  pkgs,
  ...
}: {
  home.packages = with pkgs; [
    gh
    gh-stack # GitHub native stacked PRs; run as gh-stack (not registered as a gh extension)
    git
    git-filter-repo
    lazygit
  ];
  # Git Configs
  programs.git = {
    enable = true;
    settings = {
      alias.lola = "log --graph --decorate --pretty=oneline --abbrev-commit --all";
      user.name = "Chun Yu";
      user.email = lib.mkDefault "lamchunyu00@gmail.com";
    };
  };

  # Global gitignore (git reads ~/.config/git/ignore when core.excludesFile is unset)
  xdg.configFile."git/ignore".text = ''
    .wakatime-project
    **/.claude/settings.local.json
  '';

  # Delta
  programs.delta = {
    enable = true;
    enableGitIntegration = true;
  };

  # LazyGit Config
  home.file.".config/lazygit/config.yml" = {
    source = ../../config/lazygit/config.yml;
  };
}
