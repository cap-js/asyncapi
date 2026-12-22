const { definitionToSchema } = require('./definition')
const { getEventName } = require('../../utils')
const { addComponent } = require('../names')

module.exports = function csnToJSONSchema(definitions, events, i18nBundle) {
    let schemaCache = {}
    let schema = {}

    events.forEach(event => {
        const eventName = getEventName(event, definitions[event])
        addComponent(schema, eventName, definitionToSchema(event, definitions, schemaCache, i18nBundle), 'schema')
    })

    return schema
}
