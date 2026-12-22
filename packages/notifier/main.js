import log from 'log'
import nats from 'node-nats-streaming'
import { sendMail } from './lib/mail'
require('log-node')()

const express = require('express')
const app = express()
const port = 3000

const CLUSTER_ID = process.env.MEDITOR_NATS_CLUSTER_ID || 'test-cluster'
const CLIENT_ID = process.env.MEDITOR_NATS_CLIENT_ID || 'meditor_notifier'
const SERVER = process.env.MEDITOR_NATS_SERVER || 'nats://meditor_nats:4222'
const CHANNEL_NAME = process.env.MEDITOR_NATS_NOTIFICATIONS_CHANNEL || 'meditor-notifications'

log.notice(`Attempting to connect client (${CLIENT_ID}) to NATS (Cluster: ${CLUSTER_ID}, Server: ${SERVER})`)

const stan = nats.connect(CLUSTER_ID, CLIENT_ID, SERVER)

//globle varieble to test if NATS is healthy
let isHealthy = false
stan.on('connect', () => {
    isHealthy = true
    log.notice('Connected to NATS successfully')

    //callback that gets trigger when NATS is unhealthy
    stan.on('connection_lost', (error) => {
        isHealthy = false
        console.log('disconnected from NATS', error)
    })
    const subscription = getDurableSubscriptionToChannel(CHANNEL_NAME)
    subscription.on('message', handleMessage)
})

// gracefully handle shutdown by closing connection to NATS server
process.on('SIGTERM', () => {
    log.notice('SIGTERM received, closing NATS connection and shutting down')
    stan.close()
})


// route handler to check meditor notifier it self is healthy 
app.get('/health', (req, res) => {
    res.status(200).json({ isHealthy });
});

app.listen(port, () => {
    console.log(`Meditor notifier listening on port ${port}`)
})

/**
 * handle message received from the subscribed NATS channel
 * @param {*} message 
 */
async function handleMessage(message) {
    log.debug('Message received, processing now ', message.getData())

    const parsedMessage = JSON.parse(message.getData())
    const { execFileSync } = require('child_process');
    const path = require('path');

    /*try {
        var to = parsedMessage.to;
        // check if leaving "Draft" state
        if (parsedMessage.subject.includes("Under Review")){
            // call checkMetadataContact.py to get name of person to be notified
            console.log("Executing the checkMetadatContact script to find who should be notified");
            var user = parsedMessage.body.split("document drafted by ");
            var user = user.join(" ").split(" has been marked by")[0];
            console.log(`User is ${user}`);
            var validatorPath = path.join(__dirname, '../validator/');
            var stdout = execFileSync('/opt/venv/bin/python', [`${validatorPath}checkMetadataContact.py`, user, `${validatorPath}orderedCleanXML.xml`], { encoding: 'utf8'});
            console.log(`STDOUT: ${stdout}`);
            // if a list is returned
            if (Array.isArray(stdout)){
                if (stdout.length === 1){
                    var toBeNotified = stdout[0].replace(".", " ");
                    var filteredTo = to.filter(item => item.includes(toBeNotified));
                } else {
                    var toBeNotified = stdout.map(str => str.replaceAll(".", " "));
                    var filteredTo = to.filter(item => 
                    toBeNotified.some(sub => item.includes(sub))
                    );
                }
            } else {
                // email is for curation manager or SMWT General Email
                if (stdout == "smwt-working-group@lists.nasa.gov"){
                    var toBeNotified = stdout;
                } else {
                    var toBeNotified = stdout.replace(".", " ");
                }
                var filteredTo = to.filter(item => item.includes(toBeNotified));
            }
            // overwrite 'to' var if toBeNotified uses mEditor
            if (filteredTo.length > 0) {
                to = filteredTo;
            }
        }
        */await sendMail(
            parsedMessage.subject,
            parsedMessage.body,
            `${parsedMessage.body}<p>See <a href="${parsedMessage.link.url}">${parsedMessage.link.label}</a> for more details.</p>`,
            parsedMessage.to.join(),
            //to.join(),
            parsedMessage.cc.join(),
        )

        log.debug('Successfully processed message, sending acknowledgement to NATS')

        message.ack()
    //} catch (err) {
      //  console.error('Failed to process message', err)
    //}
}

/**
 * A durable subscription means that NATS can keep track of which messages a client received
 * in the event of client downtime.
 * @param {string} channel 
 */
function getDurableSubscriptionToChannel(channel) {
    let options = stan.subscriptionOptions()
    options.setDeliverAllAvailable()
    options.setDurableName(`${CLIENT_ID}-${CHANNEL_NAME}`) // to be durable, this name should be unique to the client

    // only include these if you want to manual acknowledge you received a message!
    // NATS will keep resending messages until you acknowledge you got it
    options.setManualAckMode(true)
    options.setAckWait(60 * 1000)

    return stan.subscribe(channel, options)
}
