/* Both pages must open the identical LocalForage database. */
localforage.config({
    driver: [localforage.INDEXEDDB, localforage.WEBSQL, localforage.LOCALSTORAGE],
    name: 'ChatApp_V3', version: 1.0, storeName: 'chat_data',
    description: 'Storage for Chat App V3'
});
