import type { ClientModule } from 'claude-code'

/**
 * Draws nothing; posts "back" when the app's window comes back into focus, so the big crab, waiting for the
 * person after a turn, knows they have returned. Set while the crab waits; a window already in focus then posts
 * nothing until it leaves and comes back.
 */
const Focus: ClientModule<null, { isFocused: boolean }> = (_props, surface) => {
  const { Box } = surface.elements
  const was = surface.state?.isFocused
  if (was !== surface.isWindowFocused) {
    if (was === false) surface.post('back')
    surface.setState({ isFocused: surface.isWindowFocused })
  }
  return <Box width={1} height={1} />
}
export default Focus
