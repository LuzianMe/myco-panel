import type { ClientModule } from 'claude-code'

/**
 * Draws nothing over one of the small buttons on your Myco-Brawn's pocket and posts "down" and "up" as the left button
 * goes down and comes up there: the hooks tell a press from a hold.
 */
const Press: ClientModule<null, null> = (_props, surface) => {
  const { Box } = surface.elements
  surface.onPointer(event => {
    if (event.button !== 'left') return
    if (event.type === 'down') surface.post('down')
    if (event.type === 'up') surface.post('up')
  })
  return <Box width="100%" height="100%" />
}
export default Press
