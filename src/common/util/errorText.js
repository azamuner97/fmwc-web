/**
 * What to show of an error. The server answers a refusal with a stack trace: its first line without the class names
 * is the sentence for the user.
 */
export default (message) =>
  message?.includes('\n')
    ? message.split('\n')[0].replace(/^(?:(?:[\w$]+\.)*[\w$]+(?:Exception|Error)?:\s*)+/i, '')
    : message;
