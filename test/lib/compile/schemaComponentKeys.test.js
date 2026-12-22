const { describe, test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const cds = require('@sap/cds')
const toAsyncAPI = require('../../../lib/compile')
const csnToJSONSchema = require('../../../lib/compile/components/schemas')
const { definitionsToMessages } = require('../../../lib/compile/components/messages')

const eventType = 'sapit/fulfillment/landscapehub/landscapes/changed/v1'
const componentKey = 'sapit_fulfillment_landscapehub_landscapes_changed_v1'

function resolveReference(document, reference) {
    assert.ok(reference.startsWith('#/'))
    return reference.slice(2).split('/').reduce((value, segment) => {
        const key = segment.replace(/~1/g, '/').replace(/~0/g, '~')
        assert.ok(Object.hasOwn(value, key), `Unresolved reference: ${reference}`)
        return value[key]
    }, document)
}

function definitionsFor(name) {
    return {
        'S.Changed': {
            kind: 'event', _service: { name: 'S' }, '@AsyncAPI.EventType': name,
            elements: { ID: { type: 'cds.String', notNull: true } }
        }
    }
}

describe('AsyncAPI schema component keys: unit tests', () => {
    for (const [name, key] of [[eventType, componentKey], ['a//b/', 'a__b_'], ['a~b#c', 'a_b_c'], ['com.sap.Valid-v1', 'com.sap.Valid-v1']]) {
        test(`schema keys and message payload references agree for ${name}`, () => {
            const definitions = definitionsFor(name)
            const events = Object.keys(definitions)
            const schemas = csnToJSONSchema(definitions, events, null)
            const messages = definitionsToMessages(definitions, events, {}, null)
            assert.deepEqual(Object.keys(schemas), [key])
            assert.match(key, /^[a-zA-Z0-9.\-_]+$/)
            const message = Object.values(messages).find(entry => entry.name === name)
            const reference = message.payload.$ref
            assert.equal(reference, `#/components/schemas/${key}`)
            const schema = resolveReference({ components: { schemas } }, reference)
            assert.deepEqual(schema, { type: 'object', properties: { ID: { type: 'string' } }, required: ['ID'] })
            assert.equal(message.name, name)
            assert.equal(message.headers.properties.type.const, name)
            assert.deepEqual(JSON.parse(JSON.stringify(schemas)), schemas)
        })
    }

    test('prototype-like schema keys are preserved as own properties', () => {
        for (const name of ['__proto__', 'constructor', 'toString']) {
            const definitions = definitionsFor(name)
            const schemas = csnToJSONSchema(definitions, Object.keys(definitions), null)
            assert.deepEqual(Object.keys(schemas), [name])
            assert.equal(schemas[name].type, 'object')
            assert.equal(Object.getPrototypeOf(schemas), Object.prototype)
            assert.deepEqual(JSON.parse(JSON.stringify(schemas)), schemas)
        }
    })

    test('normalizing the key does not change nested payloads, arrays, enums or required properties', () => {
        const definitions = definitionsFor(eventType)
        definitions['S.Changed'].elements.nested = { elements: { value: { type: 'cds.Integer' } } }
        definitions['S.Changed'].elements.values = { items: { type: 'cds.String' } }
        definitions['S.Changed'].elements.state = { type: 'cds.String', enum: { open: { val: 'OPEN' }, closed: { val: 'CLOSED' } } }
        const actual = csnToJSONSchema(definitions, Object.keys(definitions), null)
        definitions['S.Changed']['@AsyncAPI.EventType'] = 'valid.event.v1'
        const expected = csnToJSONSchema(definitions, Object.keys(definitions), null)
        assert.deepEqual(actual[componentKey], expected['valid.event.v1'])
        assert.deepEqual(actual[componentKey].required, ['ID'])
        assert.equal(actual[componentKey].properties.nested.properties.value.type[0], 'integer')
        assert.equal(actual[componentKey].properties.values.items.type, 'string')
        assert.deepEqual(actual[componentKey].properties.state.enum, ['open', 'closed', null])
    })

    test('empty event lists produce an empty schema map', () => {
        assert.deepEqual(csnToJSONSchema({}, [], null), {})
    })

    for (const names of [['a/b', 'a_b'], ['a_b', 'a/b'], ['a/b', 'a?b'], ['same', 'same'], ['__proto__', '__proto__']]) {
        test(`rejects schema key collisions for ${JSON.stringify(names)}`, () => {
            const definitions = { ...definitionsFor(names[0]), 'S.Other': definitionsFor(names[1])['S.Changed'] }
            assert.throws(() => csnToJSONSchema(definitions, Object.keys(definitions), null), /Duplicate AsyncAPI schema component key/)
        })
    }
})

describe('AsyncAPI schema component keys: compiler regressions', () => {
    beforeEach(() => {
        cds.env.export = { asyncapi: { application_namespace: 'com.sap.test', merged: { title: 'Merged', version: '1.0.0' } } }
    })

    for (const annotation of ['@AsyncAPI.EventType', '@topic']) {
        for (const mode of ['default', 'selected', 'all', 'merged']) {
            test(`${annotation} slash-separated names in ${mode} output`, () => {
                const source = `
                    type Details { value: Integer; };
                    service S {
                        ${annotation}: '${eventType}'
                        event Changed { ID: String not null; nested: Details; values: many String; };
                        @AsyncAPI.EventType: 'com.sap.Unchanged.v1'
                        @AsyncAPI.ChannelName: 'custom/unchanged'
                        event Unchanged { value: String; };
                    }
                    ${mode === 'default' ? '' : 'service Other { @topic: \'other/topic\' event Changed { value: Integer; }; }'}
                `
                const csn = cds.compile.to.csn(source)
                const options = mode === 'selected' ? { service: 'S' } : mode === 'all' ? { service: 'all' } : mode === 'merged' ? { service: 'all', 'asyncapi:merged': true } : {}
                const output = toAsyncAPI(csn, options)
                const documents = mode === 'all' ? [...output].map(([document]) => document) : [output]
                const document = documents.find(doc => Object.hasOwn(doc.channels, eventType))
                const message = Object.values(document.components.messages).find(entry => entry.name === eventType)
                const schema = resolveReference(document, message.payload.$ref)
                assert.equal(schema, document.components.schemas[componentKey])
                assert.equal(message.payload.$ref, `#/components/schemas/${componentKey}`)
                assert.equal(message.name, eventType)
                assert.equal(message.headers.properties.type.const, eventType)
                assert.ok(!Object.hasOwn(document.components.schemas, eventType))
                assert.deepEqual(schema.required, ['ID'])
                assert.deepEqual(schema.properties.ID, { type: 'string' })
                assert.deepEqual(schema.properties.nested.properties.value.type, ['integer', 'null'])
                assert.equal(schema.properties.values.items.type, 'string')
                assert.equal(document.components.messages['com.sap.Unchanged.v1'].payload.$ref, '#/components/schemas/com.sap.Unchanged.v1')
                assert.ok(Object.hasOwn(document.channels, 'custom/unchanged'))
                for (const doc of documents) {
                    for (const key of Object.keys(doc.components.schemas)) assert.match(key, /^[a-zA-Z0-9.\-_]+$/)
                    for (const msg of Object.values(doc.components.messages)) resolveReference(doc, msg.payload.$ref)
                    assert.deepEqual(JSON.parse(JSON.stringify(doc)), doc)
                }
            })
        }
    }

    test('explicit EventType takes precedence over a slash-separated topic', () => {
        const csn = cds.compile.to.csn('service S { @topic: \'ignored/topic\' @AsyncAPI.EventType: \'explicit/type\' @AsyncAPI.ChannelName: \'actual/channel\' event Changed { ID: String; }; }')
        const document = toAsyncAPI(csn)
        const message = Object.values(document.components.messages).find(entry => entry.name === 'explicit/type')
        assert.equal(resolveReference(document, message.payload.$ref), document.components.schemas.explicit_type)
        assert.equal(message.headers.properties.type.const, 'explicit/type')
        assert.deepEqual(Object.keys(document.components.schemas), ['explicit_type'])
        assert.ok(Object.hasOwn(document.channels, 'actual/channel'))
    })

    test('unannotated event definition names remain unchanged', () => {
        const document = toAsyncAPI(cds.compile.to.csn('service S { event Changed { ID: String; }; }'))
        assert.equal(document.components.messages['S.Changed'].payload.$ref, '#/components/schemas/S.Changed')
        assert.equal(document.components.messages['S.Changed'].headers.properties.type.const, 'S.Changed')
        resolveReference(document, document.components.messages['S.Changed'].payload.$ref)
    })

    for (const mode of ['selected', 'all', 'merged']) {
        test(`handles normalization collisions in ${mode} output`, () => {
            // Reject collisions whether the message or schema generator detects them first.
            const source = mode === 'selected'
                ? 'service S { @topic: \'a/b\' event First { ID: String; }; @topic: \'a?b\' event Second { ID: String; }; }'
                : 'service S { @topic: \'a/b\' event First { ID: String; }; } service Other { @topic: \'a?b\' event Second { ID: String; }; }'
            const csn = cds.compile.to.csn(source)
            if (mode === 'all') {
                const documents = [...toAsyncAPI(csn, { service: 'all' })]
                assert.equal(documents.length, 2)
                for (const [document] of documents) assert.deepEqual(Object.keys(document.components.schemas), ['a_b'])
            } else {
                const options = mode === 'selected' ? { service: 'S' } : { service: 'all', 'asyncapi:merged': true }
                assert.throws(() => toAsyncAPI(csn, options), /Duplicate AsyncAPI (?:message|schema) component key "a_b"/)
            }
        })
    }
})
