import log from 'log'
import nats from 'node-nats-streaming'
require('log-node')()
import "regenerator-runtime/runtime";
const CLIENT_ID = 'SPASE_XML_Creator'      // change this to uniquely identify the subscriber
const SUBSCRIBED_CHANNELS = ['meditor-SMWG---Person', 'meditor-NASA---NumericalData']    // one or more channels to subscribe to
const TARGET = "xmlConverter"      // some short identifier to describe where the document went (ex. "cmr")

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

	if (parsedMessage.state == "Approved" || parsedMessage.state == "Deleted") {
		var duplicate = false;
		var valid = true;
		const path = require('path');
		var fs = require('fs');
		
		// get both the draft JSON file and the approved document
		var draftJSON = parsedMessage.document["SPASE_ID"].split('spase://')[1];
		var validatorPath = path.join(__dirname, '../validator/');
		const filePath = `${validatorPath}draftJSONs/${draftJSON}.json`;
		var approvedDocument = parsedMessage.document["Spase"];

		try {
			// basic success or failure acknowledgement to be sent back to mEditor
			let exampleAcknowledgement = {
				"time": (new Date()).getTime(),
				"id": parsedMessage.id,
				"model": parsedMessage.document['x-meditor'].model,
				"target": TARGET,
				"url": `http://localhost:8080/index.html?file=xml_files/${draftJSON}.xml`,
				"message": "An XML version of this SPASE record has successfully been created and pushed to Github.",
				"statusCode": "200",
			}

			// Read and parse the original draft file
			const file1 = JSON.parse(fs.readFileSync(filePath, 'utf8'));

			// Check to see if submitted by API -- these are handled separately 
			// 	so that batch changes can be grouped within one commit
			if (Object.hasOwn(file1["x-meditor"], "submittedByAPI")) {
				var submittedByAPI = true;
				console.log("This was submitted by the API");
			}

			if (parsedMessage.state == "Approved") {
				console.log("Recognized an approved record");

				// determine if record was changed by the reviewer since the last edit
				// get diff of "Spase" elt in JSONs to determine if anything changed (mEditor-specific
				//	fields are not relevant)
				try {
					// Read and parse the reviewed file
					const file2 = JSON.parse(JSON.stringify(approvedDocument));

					// Normalize and compare
					var isIdentical = stableStringify(file1["Spase"]) === stableStringify(file2);

					if (isIdentical) {
						console.log("No changes were made by the reviewer.");
					} else {
						console.log("The reviewer has made changes.");
					}
				} catch (error) {
					console.error("Error reading or parsing files:", error.message);
				}

				// convert the JSON to XML while properly handling the attributes and reordering as well as
				//		removal of the extra mEditor tags
				var xmlJS = require('xml-js');
				//console.log(process.version);
				const cwd = process.cwd();
				console.log("CWD is " + cwd);
				var options = {compact: true, spaces: 4};
				var result = xmlJS.js2xml(parsedMessage.document, options)
				fs.writeFileSync(`${cwd}/initialXML.xml`, result, (err) => {
					if (err) throw err;
					console.log('The initial XML file has been saved!');
				});
				const { execSync } = require('child_process');
				const { execFileSync } = require('child_process');

				try {
					// call xmlCorrection script to fix formatting and order
					const correctionCommand = `/opt/venv/bin/python correctXML.py initialXML.xml`;
					const reorderCommand = `/opt/venv/bin/python reorderXML.py`; //${cwd}/cleanedXML.xml`;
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

					if (!isIdentical) {
						// check for SMWT MetadataContact
						console.log("Executing the checkMetadataContact script");
						var stdout = execFileSync('/opt/venv/bin/python', [`${validatorPath}checkMetadataContact.py`, JSON.stringify(parsedMessage.document)], { encoding: 'utf8'});
						console.log(`STDOUT: ${stdout}`);
						if (stdout.includes("No MetadataContacts found, adding SMWT") || stdout.includes("MetadataContact is not SMWT, replacing with SMWT")) {
							exampleAcknowledgement["message"] += '\nPlease add \'spase://SMWG/Person/SMWT\' as a Contact with the MetadataContact role';
						}

						// check for duplicate SPASE record in critical repo
						console.log("Executing the duplicationCheck script");
						var stdout = execFileSync('/opt/venv/bin/python', [`${validatorPath}duplicationCheck.py`, 'cleanedXML.xml', 'True'], { encoding: 'utf8'});
						console.log(`STDOUT: ${stdout}`);
						if (stdout.includes("Duplicate SPASE record found:")) {
							exampleAcknowledgement["message"] = `DuplicationChecker returned the following message: ${stdout}`;
							exampleAcknowledgement["statusCode"] = "400";
							var duplicate = true;
						} else {
							// check for duplicate SPASE record in non-critical repo
							console.log("Executing the duplicationCheck script");
							var stdout = execFileSync('/opt/venv/bin/python', [`${validatorPath}duplicationCheck.py`, 'cleanedXML.xml'], { encoding: 'utf8'});
							console.log(`STDOUT: ${stdout}`);
							if (stdout.includes("Duplicate SPASE record found:")) {
								exampleAcknowledgement["message"] = `DuplicationChecker returned the following message: ${stdout}`;
							}
							
							// call link checker
							console.log("Executing the refcheck.js script");
							// use stdio: 'inherit' to print stdout/err no matter what
							//const stdout = execFileSync('node', ['refcheck.js', '-ue', `${cwd}/data.xml`], { encoding: 'utf8', stdio: 'inherit'});
							var stdout = execFileSync('node', [`${validatorPath}refcheck.js`, '-ue', 'cleanedXML.xml'], { encoding: 'utf8'});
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
							const stdout = execFileSync('/usr/bin/php', ['-d display_errors=1', `${validatorPath}validate.php`, `${validatorPath}spase-latest.xsd`, `${finalXML_Path}`], { encoding: 'utf8'});
							console.log(`STDOUT: ${stdout}`);
							if (!stdout.trim().includes("Validation success")) {
								if (exampleAcknowledgement["message"] && (exampleAcknowledgement["message"].includes("DuplicationChecker") || 
									exampleAcknowledgement["message"].includes("Link Checker"))) {
									exampleAcknowledgement["message"] += `Validator found issues: ${stdout}`;
								} else {
									exampleAcknowledgement["message"] = `Validator found issues: ${stdout}`;
								}
								exampleAcknowledgement["statusCode"] = "400";
								var valid = false;
							}

							// call NASA_Validation script
							var stdout = execFileSync('/opt/venv/bin/python', ['NASA_Validation.py', 'cleanedXML.xml'], { encoding: 'utf8'});
							console.log(`STDOUT: ${stdout}`);
							if (stdout) {
								if (exampleAcknowledgement["message"] && (exampleAcknowledgement["message"].includes("DuplicationChecker") || 
									exampleAcknowledgement["message"].includes("Link Checker") || exampleAcknowledgement["message"].includes("Validator found issues"))) {
									exampleAcknowledgement["message"] += `Failed NASA-specific validation: ${stdout}`;
								} else {
									exampleAcknowledgement["message"] = `Failed NASA-specific validation: ${stdout}`;
								}
								exampleAcknowledgement["statusCode"] = "400";
							}
						}
					}
					exampleAcknowledgement["message"] += "\nPlease review the approved record with the SPASE Viewer at the following link:";

					// push record to associated Github
					if (!duplicate && valid) {
						if (!submittedByAPI) {
							console.log("Pushing the converted XML record to Github.");
							const stdout = execFileSync('/opt/venv/bin/python', ['publishToGithub.py', `${finalXML_Path}`], { encoding: 'utf8'});
							console.log(`STDOUT: ${stdout}`);
						// if submitted by API, save file to holding zone to be pushed with other API submissions within an hr
						} else {
							try {
								// Automatically creates file if missing, appends if present
								const stagingFilePath = path.join(__dirname, 'API_Submissions.txt');
								fs.appendFileSync(stagingFilePath, `${finalXML_Path}\n`, 'utf8');
								console.log("Added record to API Submission Staging Area to be committed within an hour.");
							} catch (error) {
								console.error('Error modifying file:', error);
							}
						}
					} else {
						console.log("Not pushing the converted XML record to Github due to validation or duplication issues.");
					}
				} catch (error) {
					// error object contains stderr and stdout from the failed command
					console.error(`Status: ${error.status}`);
					if (typeof stderr !== 'undefined') {
						console.error(`STDERR: ${error.stderr.toString()}`);
						exampleAcknowledgement["message"] = `Errors occured when running submission workflow: ${error.stderr.toString()}`;
					} else {
						console.error(`System Error: ${error.message}`);
						exampleAcknowledgement["message"] = `Errors occured when running submission workflow: ${error.message}`;
					}
					exampleAcknowledgement["statusCode"] = "400";
				}
			// if record is deleted, also need to delete on Github
			} else {
				// only needed if coming from 'Hidden' state
				console.log("Recognized a deleted record");
				exampleAcknowledgement["message"] = "This SPASE record has been deleted from mEditor.";
				var sourceState = parsedMessage.document['x-meditor']['state'];
				console.log(`Source state of deleted record is ${sourceState}`);
				if (sourceState == "Hidden") {
					// function to delete a given file
					const { unlink } = require('node:fs/promises');
					async function deleteFile(filePath) {
						try {
							await unlink(filePath);
							console.log(`Successfully deleted ${filePath}`);
						} catch (error) {
							console.error(`Error deleting file: ${error.message}`);
						}
					}
					// delete in local draftJSONs folder
					deleteFile(filePath);
					// also delete in local convertedXMLs folder
					var convertedXML_Path = `${__dirname}/convertedXMLs/${draftJSON}.xml`;
					deleteFile(convertedXML_Path);
					
					// submit for deletion on Github
					if (!submittedByAPI) {
						console.log(`Deleting record ${draftJSON}`)
						const stdout = execFileSync('/opt/venv/bin/python', ['publishToGithub.py', `delete:${draftJSON}.xml`], { encoding: 'utf8'});
						console.log(`STDOUT: ${stdout}`);
					} else {
						try {
							// Automatically creates file if missing, appends if present
							const stagingFilePath = path.join(__dirname, 'API_Submissions.txt');
							// check to make sure addition is not still pending -- if so, remove it instead of adding a deletion
							var stagingFileContent = fs.readFileSync(stagingFilePath, 'utf8');
							var lines = stagingFileContent.split('\n');
							var indexToRemove = lines.findIndex(line => line.trim() === convertedXML_Path);
							if (indexToRemove !== -1) {
								lines.splice(indexToRemove, 1);
								fs.writeFileSync(stagingFilePath, lines.join('\n'), 'utf8');
								console.log(`Removed pending addition of ${draftJSON}.xml from API Submission Staging Area.`);
							} else {
								// if not pending addition, add deletion to staging area
								fs.appendFileSync(stagingFilePath, `delete:${convertedXML_Path}\n`, 'utf8');
								console.log("Added deletion of record to API Submission Staging Area to be committed within an hour.");
							}
						} catch (error) {
							console.error('Error modifying file:', error);
						}
					}
					// modify acknowledgement message to reflect deletion
					exampleAcknowledgement["message"] = "This SPASE record has been deleted from mEditor and (soon) Github.";
				} else {
					exampleAcknowledgement["message"] = "This SPASE record has been deleted from mEditor.";
				}
			}


			log.notice('Acknowledging: ', exampleAcknowledgement);

			if (USE_MANUAL_ACKNOWLEDGEMENTS) {
				message.ack()
			}

			stan.publish('meditor-Acknowledge', JSON.stringify(exampleAcknowledgement), () => {
				log.notice('Successfully published acknowledgement');
			});
		} catch (err) {
			console.error('Failed to process message', err)
		}
	}
}

// Helper function to stringify JSON with alphabetically sorted keys
function stableStringify(obj) {
    return JSON.stringify(obj, (key, value) => {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            return Object.keys(value)
                .sort()
                .reduce((sorted, k) => {
                    sorted[k] = value[k];
                    return sorted;
                }, {});
        }
        return value;
    });
}