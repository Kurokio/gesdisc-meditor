import log from 'log'
import nats from 'node-nats-streaming'
require('log-node')()
import "regenerator-runtime/runtime";
import { option } from 'yargs';
const CLIENT_ID = 'SPASE_Validator'      // change this to uniquely identify the subscriber
const SUBSCRIBED_CHANNELS = ['meditor-SMWG---Person', 'meditor-NASA---NumericalData']    // one or more channels to subscribe to
const TARGET = "validator"      // some short identifier to describe where the document went (ex. "cmr")

// By default, NATS auto acknowledges on delivery. Set this to true to manually acknowledge instead.
// NATS will keep resending a message until you acknowledge you received it
// An example would be: making sure an email was sent out before acknowledging
const USE_MANUAL_ACKNOWLEDGEMENTS = false

// connection info
const CLUSTER_ID = process.env.MEDITOR_NATS_CLUSTER_ID || 'test-cluster'
const SERVER = process.env.MEDITOR_NATS_SERVER || 'nats://meditor_nats:4222'

log.notice(`Attempting to connect client (${CLIENT_ID}) to NATS (Cluster: ${CLUSTER_ID}, Server: ${SERVER})`)

const stan = nats.connect(CLUSTER_ID, CLIENT_ID, SERVER)

// connect to NATS
stan.on('connect', () => {
    log.notice('Connected to NATS successfully')

    // add a subscriber for each channel
    SUBSCRIBED_CHANNELS.forEach((channel) => {
        const subscription = getDurableSubscriptionToChannel(channel)
        subscription.on('message', handleMessage)
    })
})

// gracefully handle shutdown by closing connection to NATS server
process.on('SIGTERM', () => {
    log.notice('SIGTERM received, closing NATS connection and shutting down')
    stan.close()
})

/**
 * A durable subscription means that NATS can keep track of which messages a client received
 * in the event of client downtime.
 * @param {string} channel 
 */
function getDurableSubscriptionToChannel(channel) {
    let options = stan.subscriptionOptions()
    options.setDeliverAllAvailable()
    options.setDurableName(`${CLIENT_ID}-${channel}`) // to be durable, this name should be unique to the client

    if (USE_MANUAL_ACKNOWLEDGEMENTS) {
        options.setManualAckMode(true)
        options.setAckWait(60 * 1000)   // tell NATS to wait a minute before resending
    }

    return stan.subscribe(channel, options)
}

/**
 * handle message received from the subscribed NATS channel
 * @param {*} message 
 */
function handleMessage(message) {
    let parsedMessage = JSON.parse(message.getData())

    log.debug('Message received, processing now ', parsedMessage)

    try {
		// get title of document
		console.log(parsedMessage.document["SPASE_ID"]);
		var ResourceID = parsedMessage.document["SPASE_ID"].split('spase://')[1];

		// basic success or failure acknowledgement to be sent back to mEditor
		let exampleAcknowledgement = {
			"time": (new Date()).getTime(),
			"id": parsedMessage.id,
			"model": parsedMessage.document['x-meditor'].model,
			"target": TARGET,
			"url": `http://localhost:8080/index.html?file=xml_files/${ResourceID}.xml`,
			"message": "SPASE record has successfully passed additional checks (duplicateResourceIDs, brokenLinks, and validator).",
			"statusCode": "200",
		}

        // need to convert the parsed JSON to XML first
		var fs = require('fs');
		var xmlJS = require('xml-js');
		//console.log(process.version);
		const cwd = process.cwd();
		console.log("CWD is " + cwd);
		var options = {compact: true, spaces: 4};
		var result = xmlJS.js2xml(parsedMessage.document, options)
		fs.writeFileSync(`${cwd}/data.xml`, result);
		console.log('An XML version of the JSON record has been made');
		const { execSync } = require('child_process');
		const { execFileSync } = require('child_process');
		const path = require('path');

		if (parsedMessage.state == "Draft") {
			console.log("Recognized a draft");
			// save versioned document so can compare against one received in reviewer workflow
			const filePath = `${cwd}/draftJSONs/${ResourceID}.json`;
			// Extract the directory path from the file path
			const dirPath = path.dirname(filePath);
			// Create the directory structure if it does not exist
			fs.mkdirSync(dirPath, { recursive: true });
			fs.writeFileSync(filePath, JSON.stringify(parsedMessage.document));

			//console.log(`ls output: ${execSync( 'ls', { encoding: 'utf8' })}`);
			//console.log(`../xmlConverter/venv/bin/python -V: ${execSync( '../xmlConverter/venv/bin/python -V', { encoding: 'utf8' })}`);
			//console.log(`venv/bin/python -V: ${execSync( '.venv/bin/python -V', { encoding: 'utf8' })}`);
			//console.log(`ls output: ${execSync( `ls ${targetFolder}`, { encoding: 'utf8' })}`);
			try {
				// check for SMWT MetadataContact
				console.log("Executing the checkMetadataContact script");
				var stdout = execFileSync('/opt/venv/bin/python', ['checkMetadataContact.py', JSON.stringify(parsedMessage.document)], { encoding: 'utf8'});
				console.log(`STDOUT: ${stdout}`);
				if (stdout.includes("No MetadataContacts found, adding SMWT") || stdout.includes("MetadataContact is not SMWT, replacing with SMWT")) {
					exampleAcknowledgement["message"] += '\nPlease add \'spase://SMWG/Person/SMWT\' as a Contact with the MetadataContact role.';
				}

				// call xmlCorrection script to fix formatting and order
				var xmlConverterPath = path.join(__dirname, '../xmlConverter/');
				const correctionCommand = `/opt/venv/bin/python ${xmlConverterPath}correctXML.py data.xml`;
				const reorderCommand = `/opt/venv/bin/python ${xmlConverterPath}reorderXML.py`; //${cwd}/cleanedXML.xml`;
				console.log("Executing the correctXML.py script");
				// stdout is returned directly; use encoding: 'utf8' to get a string
				var stdout = execSync(correctionCommand, { encoding: 'utf8' });
				if (stdout){console.log(`STDOUT: ${stdout}`);}
				console.log("Executing the reorderXML.py script");
				var stdout = execSync(reorderCommand, { encoding: 'utf8' });
				if (stdout){
					console.log(`STDOUT: ${stdout}`);
					// also need to get filepath of new XML here
					// Regex finds the target phrase and captures everything after it until the end of that line
					const match = stdout.match(/Corrected XML written to: \s*(.*)/);
					if (match) {
						var finalXML_Path = match[1].trim();
						//console.log(extractedText); // Output: /path/to/output/file.xml
					} else {
						console.log("Filepath to final XML could not be found from command output.");
					}
				}


				// check for duplicate SPASE record in critical repo
				console.log("Executing the duplicationCheck script");
				var stdout = execFileSync('/opt/venv/bin/python', ['duplicationCheck.py', `${xmlConverterPath}cleanedXML.xml`, 'True'], { encoding: 'utf8'});
				console.log(`STDOUT: ${stdout}`);
				if (stdout.includes("Duplicate SPASE record found:")) {
					exampleAcknowledgement["message"] = `DuplicationChecker returned the following message: ${stdout}`;
					exampleAcknowledgement["statusCode"] = "400";
				} else {
					// check for duplicate SPASE record in non-critical repo
					console.log("Executing the duplicationCheck script");
					var stdout = execFileSync('/opt/venv/bin/python', ['duplicationCheck.py', `${xmlConverterPath}cleanedXML.xml`], { encoding: 'utf8'});
					console.log(`STDOUT: ${stdout}`);
					if (stdout.includes("Duplicate SPASE record found:")) {
						exampleAcknowledgement["message"] = `DuplicationChecker returned the following message: ${stdout}`;
					}
					
					// call link checker
					console.log("Executing the refcheck.js script");
					// use stdio: 'inherit' to print stdout/err no matter what
					//const stdout = execFileSync('node', ['refcheck.js', '-ue', `${cwd}/data.xml`], { encoding: 'utf8', stdio: 'inherit'});
					var stdout = execFileSync('node', ['refcheck.js', '-ue', `${xmlConverterPath}cleanedXML.xml`], { encoding: 'utf8'});
					console.log(`STDOUT: ${stdout}`);
					if (stdout.includes("INVALID:")) {
						if (exampleAcknowledgement["message"] && exampleAcknowledgement["message"].includes("DuplicationChecker")) {
							exampleAcknowledgement["message"] += `Link Checker found issues: ${stdout}`;
						} else {
							exampleAcknowledgement["message"] = `Link Checker found issues: ${stdout}`;
						}
						exampleAcknowledgement["statusCode"] = "400";
						//return;
					}

					// call validation script
					// looks like `php validate.php spase-latest.xsd <record>.xml`
					console.log("Executing the validation script");
					var stdout = execFileSync('/usr/bin/php', ['-d display_errors=1', 'validate.php', `${xmlConverterPath}spase-latest.xsd`, `${finalXML_Path}`], { encoding: 'utf8'});
					console.log(`STDOUT: ${stdout}`);
					if (!stdout.trim().includes("Validation success")) {
						if (exampleAcknowledgement["message"] && (exampleAcknowledgement["message"].includes("DuplicationChecker") || 
							exampleAcknowledgement["message"].includes("Link Checker"))) {
							exampleAcknowledgement["message"] += `Validator found issues: ${stdout}`;
						} else {
							exampleAcknowledgement["message"] = `Validator found issues: ${stdout}`;
						}
						exampleAcknowledgement["statusCode"] = "400";
					}

					// call NASA_Validation script
					var stdout = execFileSync('/opt/venv/bin/python', ['NASA_Validation.py', `${xmlConverterPath}cleanedXML.xml`], { encoding: 'utf8'});
					console.log(`STDOUT: ${stdout}`);
					if (stdout.trim().includes("Please")) {
						if (exampleAcknowledgement["message"] && (exampleAcknowledgement["message"].includes("DuplicationChecker") || 
							exampleAcknowledgement["message"].includes("Link Checker") || exampleAcknowledgement["message"].includes("Validator found issues"))) {
							exampleAcknowledgement["message"] += `Failed NASA-specific validation: ${stdout}`;
						} else {
							exampleAcknowledgement["message"] = `Failed NASA-specific validation: ${stdout}`;
						}
						exampleAcknowledgement["statusCode"] = "400";
					}

					exampleAcknowledgement["message"] += "\nYou may review your draft record with the SPASE Viewer at the following link:";

			}} catch (error) {
				// error object contains stderr and stdout from the failed command
				console.error(`Status: ${error.status}`);
				if (typeof stderr !== 'undefined') {
					console.error(`STDERR: ${error.stderr.toString()}`);
					exampleAcknowledgement["message"] = `Errors occured when running validation suite: ${error.stderr.toString()}`;
				} else {
					console.error(`System Error: ${error.message}`);
					exampleAcknowledgement["message"] = `Errors occured when running validation suite: ${error.message}`;
				}
				exampleAcknowledgement["statusCode"] = "400";
			}
		}


        log.notice('Acknowledging: ', exampleAcknowledgement);

        if (USE_MANUAL_ACKNOWLEDGEMENTS) {
            message.ack()
        }

        stan.publish('meditor-Acknowledge', JSON.stringify(exampleAcknowledgement), () => {
            log.notice('Successfully published acknowledgement');
        });

		// Publish the viewer event ONLY after the workflow safely acknowledges
		/*const eventPayload = {
			file: "convertedXMLs/orderedCleanXML.xml",
			timestamp: new Date().toISOString()
		};

		stan.publish('spase-viewer-ready', JSON.stringify(eventPayload), (guid) => {
			log.notice(`Published file ready event to NATS for viewer (GUID: ${guid})`);
		});*/
    } catch (err) {
        console.error('Failed to process message', err)
    }
}
