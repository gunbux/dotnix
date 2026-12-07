-- Rex configuration, linked by modules/darwin/rex.nix (programs.rex.config).
-- Home Manager reloads it on switch; after editing by hand, run `rex config reload`.
-- Rex's own Cmd shortcuts stay as they are (Cmd+K sessions, Cmd+P go to
-- anything, Cmd+T tab, Cmd+D split). The Ctrl+A sequences below mirror
-- config/tmux/tmux.conf for muscle memory.

-- Ctrl+A twice sends a real Ctrl+A to the shell (start of line).
rex.bind("ctrl+a>ctrl+a", "pane.send_key", { key = "ctrl+a" })

-- Windows (Rex tabs)
rex.bind("ctrl+a>c", "client.tab.new")
rex.bind("ctrl+a>n", "client.tab.next")
rex.bind("ctrl+a>p", "client.tab.previous")

-- Splits: % and " on a US layout
rex.bind("ctrl+a>shift+5", "pane.split", { direction = "right" })
rex.bind("ctrl+a>shift+'", "pane.split", { direction = "down" })
rex.bind("ctrl+a>z", "pane.zoom")
rex.bind("ctrl+a>x", "pane.close")

-- Vim-style pane selection, as in tmux.conf
rex.bind("ctrl+a>h", "pane.focus.left")
rex.bind("ctrl+a>j", "pane.focus.down")
rex.bind("ctrl+a>k", "pane.focus.up")
rex.bind("ctrl+a>l", "pane.focus.right")

-- Sessions, in place of `tmux ls` / `tmux a -t`
rex.bind("ctrl+a>s", "session.switch")
