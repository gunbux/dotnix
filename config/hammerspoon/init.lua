-- Don't initialize window filters or event taps before Accessibility is granted.
-- Reload into a fresh Lua runtime when permission becomes available.
if not hs.accessibilityState() then
  hs.printf("PaperWM is waiting for Hammerspoon Accessibility permission.")
  PaperWMPermissionTimer = hs.timer.doEvery(2, function()
    if hs.accessibilityState() then
      PaperWMPermissionTimer:stop()
      hs.reload()
    end
  end)
  return
end

-- PaperWM is pinned by Nix and loaded from ~/.hammerspoon/Spoons.
PaperWM = hs.loadSpoon("PaperWM")
local prune_closed_windows = dofile(hs.configdir .. "/cleanup.lua")(PaperWM)
hs.window.animationDuration = 0
PaperWM.window_gap = 8
PaperWM.window_ratios = { 1 / 3, 1 / 2, 2 / 3, 1 }
PaperWM.default_width = 1
PaperWM.center_mouse = false
PaperWM.move_window_keep_space = true
PaperWM.scroll_window = { "alt" }
PaperWM.scroll_gain = 4
-- Preserve macOS's existing trackpad gestures for Spaces.
PaperWM.swipe_fingers = 0
PaperWM.window_filter:rejectApp("System Settings")
-- Finder stays running after closing its windows; keep it outside the tiled strip.
PaperWM.window_filter:rejectApp("Finder")

local running = true
local keys = {
  focus_left = { { "alt" }, "h" },
  focus_down = { { "alt" }, "j" },
  focus_up = { { "alt" }, "k" },
  focus_right = { { "alt" }, "l" },
  swap_left = { { "alt", "ctrl" }, "h" },
  swap_down = { { "alt", "ctrl" }, "j" },
  swap_up = { { "alt", "ctrl" }, "k" },
  swap_right = { { "alt", "ctrl" }, "l" },
  switch_space_l = { { "alt" }, "i" },
  switch_space_r = { { "alt" }, "u" },
  switch_recent_space = { { "alt" }, "tab" },
  center_window = { { "alt" }, "c" },
  full_width = { { "alt" }, "f" },
  cycle_width = { { "alt" }, "r" },
  reverse_cycle_width = { { "alt" }, "-" },
  increase_width = { { "alt" }, "=" },
  cycle_height = { { "alt", "shift" }, "r" },
  toggle_floating = { { "alt" }, "g" },
  toggle_stack = { { "alt" }, "w" },
  slurp_in = { { "alt" }, "[" },
  barf_out = { { "alt" }, "]" },
  refresh_windows = { { "alt", "shift" }, "t" },
}
for index = 1, 9 do
  keys["switch_space_" .. index] = { { "alt" }, tostring(index) }
  keys["move_window_" .. index] = { { "alt", "ctrl" }, tostring(index) }
end
local actions = PaperWM.actions.actions()
local guarded_actions = {}
for name, callback in pairs(actions) do
  guarded_actions[name] = function(...)
    if running or name:match("^switch_") then return callback(...) end
  end
end
hs.spoons.bindHotkeysToSpec(guarded_actions, keys)
for key, direction in pairs({ left = "left", down = "down", up = "up", right = "right" }) do
  hs.hotkey.bind({ "alt" }, key, guarded_actions["focus_" .. direction])
  hs.hotkey.bind({ "alt", "ctrl" }, key, guarded_actions["swap_" .. direction])
end
-- Cycle through monitors in System Settings order. PaperWM's own move_window_l/r
-- need horizontally adjacent displays, but the README recommends stacking them.
local function adjacent_screen(screen, offset)
  return offset > 0 and screen:next() or screen:previous()
end

local function focus_screen(offset)
  local focused = hs.window.focusedWindow()
  local current = focused and focused:screen() or hs.mouse.getCurrentScreen()
  local target = adjacent_screen(current, offset)
  if target == current then return end
  -- orderedWindows is front-to-back, so this is the most recent window there.
  for _, win in ipairs(hs.window.orderedWindows()) do
    if win:screen() == target and win:isStandard() and win:isVisible() then
      win:focus()
      return
    end
  end
  -- Empty monitor: move the pointer there so the next click or launch lands on it.
  hs.mouse.absolutePosition(target:frame().center)
end

local function move_window_to_screen(offset)
  local win = hs.window.focusedWindow()
  if not running or not win then return end
  local old_screen = win:screen()
  local target = adjacent_screen(old_screen, offset)
  if target == old_screen then return end
  -- Float the window while it moves so PaperWM retiles the old Space, then tile it
  -- into the target monitor's active Space, the same way PaperWM moves windows.
  local was_tiled = not PaperWM.floating.isFloating(win)
  if was_tiled then PaperWM.floating.toggleFloating(win) end
  win:moveToScreen(target, false, true, 0)
  if not was_tiled then return end
  local started = hs.timer.secondsSinceEpoch()
  hs.timer.waitUntil(function()
    return win:screen() ~= old_screen or hs.timer.secondsSinceEpoch() - started > 1
  end, function()
    PaperWM.floating.toggleFloating(win)
    win:focus()
  end, 0.05)
end

hs.hotkey.bind({ "alt" }, ",", function() focus_screen(-1) end)
hs.hotkey.bind({ "alt" }, ".", function() focus_screen(1) end)
hs.hotkey.bind({ "alt", "ctrl" }, ",", function() move_window_to_screen(-1) end)
hs.hotkey.bind({ "alt", "ctrl" }, ".", function() move_window_to_screen(1) end)

-- Rex is the main terminal (modules/darwin/rex.nix); by bundle ID because
-- Home Manager links the app outside /Applications.
hs.hotkey.bind({ "alt" }, "return", function() hs.application.launchOrFocusByBundleID("com.superlogical.rex") end)
hs.hotkey.bind({ "alt" }, "b", function() hs.application.launchOrFocus("Zen") end)

local function toggle_paperwm()
  if running then PaperWM:stop() else PaperWM:start() end
  running = not running
end
-- A recovery shortcut releases control and brings tiled windows into bounds.
hs.hotkey.bind({ "alt", "shift" }, "escape", toggle_paperwm)

PaperWM:start()
-- Locking can drop windows from the layout while leaving them parked offscreen,
-- and AX geometry is unreliable while locked. Pause cleanup and re-adopt windows.
local locked = false
PaperWMCleanupTimer = hs.timer.doEvery(2, function()
  if running and not locked then prune_closed_windows() end
end)
local caffeinate = hs.caffeinate.watcher
PaperWMLockWatcher = caffeinate.new(function(event)
  if event == caffeinate.screensDidLock then
    locked = true
  elseif event == caffeinate.screensDidUnlock or event == caffeinate.systemDidWake then
    if event == caffeinate.screensDidUnlock then locked = false end
    hs.timer.doAfter(1, function()
      if running then PaperWM.windows.refreshWindows() end
    end)
  end
end)
PaperWMLockWatcher:start()
hs.shutdownCallback = function()
  PaperWM:stop()
end
