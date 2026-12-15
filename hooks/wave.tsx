import type { ClientModule } from 'claude-code'

/** Draws nothing over the big button on your Myco-Brawn's pocket and posts "wave" on each left click there. */
const Wave: ClientModule<null, null> = (_props, surface) => {
  const { Box } = surface.elements
  surface.onPointer(event => {
    if (event.type === 'down' && event.button === 'left') surface.post('wave')
  })
  return <Box width="100%" height="100%" />
}
export default Wave
