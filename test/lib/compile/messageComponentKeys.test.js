const { describe, test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const cds = require('@sap/cds')
const toAsyncAPI = require('../../../lib/compile')
const getChannels = require('../../../lib/compile/channels')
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

function definitionsFor(name, annotations = {}) {
    return {
        'S.Changed': {
            kind: 'event', _service: { name: 'S' }, '@AsyncAPI.EventType': name,
            elements: { ID: { type: 'cds.String' } }, ...annotations
        }
    }
}

describe('AsyncAPI message component keys: unit tests', () => {
    for (const [name, key] of [[eventType, componentKey], ['a//b/', 'a__b_'], ['a~b#c', 'a_b_c'], ['com.sap.Valid-v1', 'com.sap.Valid-v1'], ['__proto__', '__proto__']]) {
        test(`message keys and channel references agree for ${name}`, () => {
            const channelName = name === '__proto__' ? 'safe/channel' : name
            const definitions = definitionsFor(name, { '@AsyncAPI.ChannelName': channelName })
            const events = Object.keys(definitions)
            const messages = definitionsToMessages(definitions, events, {}, null)
            const channels = getChannels(definitions, events)
            assert.deepEqual(Object.keys(messages), [key])
            assert.match(key, /^[a-zA-Z0-9.\-_]+$/)
            const reference = channels[channelName].subscribe.message.$ref
            assert.equal(reference, `#/components/messages/${key}`)
            const message = resolveReference({ components: { messages } }, reference)
            assert.equal(message.name, name)
            assert.equal(message.headers.properties.type.const, name)
            assert.equal(message['x-service-name'], 'S')
            assert.deepEqual(JSON.parse(JSON.stringify(messages)), messages)
        })
    }

    test('preserves custom channel names, annotations, descriptions and traits', () => {
        const definitions = definitionsFor(eventType, {
            '@AsyncAPI.ChannelName': 'custom/channel/v1',
            '@description': 'Landscape changed', '@AsyncAPI.EventSchemaVersion': '1.0.0'
        })
        const events = Object.keys(definitions)
        const messages = definitionsToMessages(definitions, events, {}, null)
        assert.equal(getChannels(definitions, events)['custom/channel/v1'].subscribe.message.$ref, `#/components/messages/${componentKey}`)
        assert.equal(messages[componentKey].description, 'Landscape changed')
        assert.equal(messages[componentKey]['x-sap-event-version'], '1.0.0')
        assert.deepEqual(messages[componentKey].traits, [{ $ref: '#/components/messageTraits/CloudEventsContext.v1' }])
    })

    test('empty event lists produce empty maps', () => {
        assert.deepEqual(definitionsToMessages({}, [], {}, null), {})
        assert.deepEqual(getChannels({}, []), {})
    })

    for (const names of [['a/b', 'a_b'], ['a_b', 'a/b'], ['a/b', 'a?b'], ['same', 'same']]) {
        test(`rejects message key collisions for ${JSON.stringify(names)}`, () => {
            const definitions = { ...definitionsFor(names[0]), 'S.Other': definitionsFor(names[1])['S.Changed'] }
            assert.throws(() => definitionsToMessages(definitions, Object.keys(definitions), {}, null), /Duplicate AsyncAPI message component key/)
        })
    }
})

describe('AsyncAPI message component keys: compiler regressions', () => {
    beforeEach(() => {
        cds.env.export = { asyncapi: { application_namespace: 'com.sap.test', merged: { title: 'Merged', version: '1.0.0' } } }
    })

    for (const annotation of ['@AsyncAPI.EventType', '@topic']) {
        for (const mode of ['default', 'selected', 'all', 'merged']) {
            test(`${annotation} slash-separated names in ${mode} output`, () => {
                const source = `
                    service S {
                        ${annotation}: '${eventType}'
                        event Changed { ID: String not null; nested: { value: Integer; }; };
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
                const message = resolveReference(document, document.channels[eventType].subscribe.message.$ref)
                assert.equal(message, document.components.messages[componentKey])
                assert.equal(message.name, eventType)
                assert.equal(message.headers.properties.type.const, eventType)
                assert.equal(message['x-service-name'], 'S')
                assert.ok(!Object.hasOwn(document.components.messages, eventType))
                const unchanged = resolveReference(document, document.channels['custom/unchanged'].subscribe.message.$ref)
                assert.equal(unchanged, document.components.messages['com.sap.Unchanged.v1'])
                assert.equal(unchanged.headers.properties.type.const, 'com.sap.Unchanged.v1')
                for (const doc of documents) {
                    for (const key of Object.keys(doc.components.messages)) assert.match(key, /^[a-zA-Z0-9.\-_]+$/)
                    for (const channel of Object.values(doc.channels)) resolveReference(doc, channel.subscribe.message.$ref)
                    assert.deepEqual(JSON.parse(JSON.stringify(doc)), doc)
                }
            })
        }
    }

    test('explicit EventType takes precedence over a slash-separated topic', () => {
        const csn = cds.compile.to.csn('service S { @topic: \'ignored/topic\' @AsyncAPI.EventType: \'explicit/type\' @AsyncAPI.ChannelName: \'actual/channel\' event Changed { ID: String; }; }')
        const document = toAsyncAPI(csn)
        const message = resolveReference(document, document.channels['actual/channel'].subscribe.message.$ref)
        assert.equal(message, document.components.messages.explicit_type)
        assert.equal(message.headers.properties.type.const, 'explicit/type')
        assert.deepEqual(Object.keys(document.components.messages), ['explicit_type'])
    })

    test('unannotated event definition names remain unchanged', () => {
        const document = toAsyncAPI(cds.compile.to.csn('service S { event Changed { ID: String; }; }'))
        assert.equal(document.channels['S.Changed'].subscribe.message.$ref, '#/components/messages/S.Changed')
        assert.equal(document.components.messages['S.Changed'].headers.properties.type.const, 'S.Changed')
    })

    for (const mode of ['selected', 'all', 'merged']) {
        test(`handles cross-event normalization collisions in ${mode} output`, () => {
            const source = mode === 'selected'
                ? 'service S { @topic: \'a/b\' event First { ID: String; }; @topic: \'a_b\' event Second { ID: String; }; }'
                : 'service S { @topic: \'a/b\' event First { ID: String; }; } service Other { @topic: \'a_b\' event Second { ID: String; }; }'
            const csn = cds.compile.to.csn(source)
            if (mode === 'all') {
                const documents = [...toAsyncAPI(csn, { service: 'all' })]
                assert.equal(documents.length, 2)
                for (const [document] of documents) assert.deepEqual(Object.keys(document.components.messages), ['a_b'])
            } else {
                const options = mode === 'selected' ? { service: 'S' } : { service: 'all', 'asyncapi:merged': true }
                assert.throws(() => toAsyncAPI(csn, options), /Duplicate AsyncAPI message component key "a_b"/)
            }
        })
    }
})
