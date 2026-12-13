'use strict'

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'disallow every comment in source files' },
    schema: [],
    messages: { found: 'Comments are not allowed in this repository.' },
  },
  create(context) {
    const sourceCode = context.sourceCode
    return {
      Program() {
        for (const comment of sourceCode.getAllComments()) {
          context.report({ loc: comment.loc, messageId: 'found' })
        }
      },
    }
  },
}