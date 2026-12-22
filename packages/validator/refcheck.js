#!/usr/bin/env node
"use strict";
/**
 * Perform a check of URL or SPASE ID references in a SPASE resource description.
 * 
 * To run the tool be sure you have installed:
 * npm install yargs
 *
 * @author Todd King
 **/
const fs = require('fs');
// yargs@15
const yargs = require('yargs');
const path = require('path');
const request = require('needle');
const ftp = require("basic-ftp");
// fast-xml-parser@3.12.13
const fastXmlParser = require('fast-xml-parser');
const walk = require('./walk-tree');    // Formerly walk-folder-tree
const util = require('util');
// html-entities@1.4
const Entities = require('html-entities').XmlEntities;
const lineByLine = require('n-readlines');
const entities = new Entities();
const puppeteer = require('puppeteer');

// Configure the app
var options  = yargs
	.version('1.2.0')
	.usage('Perform a check of URL or SPASE ID references in a SPASE resource description.')
	.usage('$0 [args] <files...>')
	.example('$0 -i example.xml', 'check SPASE ID references in the given file')
	.example('$0 -u example.xml', 'check URL references in the given file')
	.example('$0 -i -u example.xml', 'check both SPASE ID and URL references in the given file')
	.epilog("Development funded by NASA's VMO project at UCLA.")
	.showHelpOnFail(false, "Specify --help for available options")
	.help('h')
	
	// version
	.options({
		// File name extensions
		'a' : {
			alias: 'authority',
			describe : 'The Naming Authority for the resource description(s).',
			type: 'string',
			// default: null
		},
    
		// Do not print trim (header) at the beginning of a table listing
		'b' : {
			alias: 'bare',
			describe : 'Do not print trim (header) at the beginning of a table listing.',
			type: 'boolean',
			default: false
		},

		// File name extensions
		'd' : {
			alias: 'dir',
			describe : 'Directory containing local resource descriptions. Directory is recursively searched for resource descriptions.',
			type: 'string',
			// default: null
		},

		// Only show errors
		'e' : {
			alias: 'errors',
			describe : 'Display information only if errors are found.',
			type: 'boolean',
			default: false
		},

		// Recheck links listed in file
		'f' : {
			alias: 'file',
			describe : 'Recheck links listed in file.',
			type: 'string'
		},

		// help text
		'h' : {
			alias : 'help',
			description: 'Show information about the app.'
		},

		// Check Resource ID references
		'i' : {
			alias: ['identifier', 'id'],
			describe : 'Check each identifier in the resource description.',
			type: 'boolean',
			default: false
		},
		
		// Lists IDs and URLs
		'l' : {
			alias: 'list',
			describe : 'List all identifiers and URLs. Do not perform referential checks.',
			type: 'boolean',
			default: false
		},

		// Recursively scan for files
		'r' : {
			alias: 'recurse',
			describe : 'Recursively process all files starting at path.',
			type: 'boolean',
			default: false
		},

		// Check Resource ID references
		's' : {
			alias: 'service',
			describe : 'The URL to the registry service to look-up resource identifiers.',
			type: 'string',
			default: 'https://spase-metadata.org/'
		},

		// Output tabular format report.
		't' : {
			alias: 'tabular',
			describe : 'Generate a tabular format report.',
			type: 'boolean',
			default: false
		},
		
		// Check URL references
		'u' : {
			alias: ['url', 'urlcheck'],
			describe : ' Check each URL in the resource description.',
			type: 'boolean',
			default: false
		},

		// Verbose flag
		'v' : {
			alias: 'verbose',
			describe : 'Show information while processing request.',
			type: 'boolean',
			default: false
		},

		// File name extensions
		'x' : {
			alias: 'ext',
			describe : 'File name extension for filtering files when processing folders.',
			type: 'string',
			default: '.xml'
		},

	})
	.argv
	;

var args = options._;

// Global variables
var fileCnt = 0;
var idCnt = 0;
var urlCnt = 0;
var urlFailureCnt = 0;
var idFailureCnt = 0;
var wasLogged = [];
var errHandler = function(err) {
    console.log(err);
};

/**
 * Check an FTP "URL". 
 * 
 * The FTP URL is parsed, an FPT connection is established to the host 
 * and a search is done for the referenced file (path).
 *
 * Returns a Promise.
 *
**/
var ftpCheck = function(url) {
	return new Promise(async function(resolve, reject) {
		const client = new ftp.Client();
		client.ftp.verbose = false;
		const urlParts = new URL(url);
		var doSecure = true;
		// if(url.startsWith("ftp:")) doSecure = false;
		//console.log("Checking ftp link")
		try {
			try {   // SSL/TSL with password
				await client.access({
					host: urlParts.hostname,
					user: "anonymous",
					password: "none@unknown.org",
					secure: true,
					secureOptions: { rejectUnauthorized: false } // Allow self-signed certs
				});
			} 
			catch(err) {
				try { // Plain with password
					await client.access({
						host: urlParts.hostname,
						user: "anonymous",
						password: "none@unknown.org",
						secure: false
					});
				} 
				catch(err) {
					throw(err);
				}
			}
			var filename = path.basename(urlParts.pathname);
			await client.cd(path.dirname(urlParts.pathname));
			var list = await client.list();
			for(let i = 0; i < list.length; i++) {
				var item = list[i];
				if(item.name == filename) { client.close(); resolve(item); return; }
			}
			// Not found if we reach here
			client.close();
			reject({name: 'File not found: ' + filename, code: 550 });
		}
		catch(err) {
			reject(err);
		}
		client.close();
	});
};

/**
 * Check an URL. 
 * 
 * The URL is parsed and if the protocol is http, https for ftp it is tested to see if
 * it points to a valid resource.
 *
 * Arguments
 *    authority: The naming authority for the resource.
 *    pathname: The pathname to the file containing the URL
 *    encodeURL: The URL with possible encoded elements.
 *
**/
var urlCheck = async function(authority, pathname, encodedURL) {
	let scanOK = true;
	let needPathname = true;
   
	urlCnt++;

	//console.log("encodedURL is " + encodedURL);
	var url = entities.decode(encodedURL.trim());
	var protocol = url.split(":", 2)[0];
	sleep();
	if(url.startsWith("http:") || url.startsWith("https:")) {
		var response = null;
		//console.log("Checking https link: " + url)
		try {
			try {
				response = await request('head', url, {response_timeout: 5000});
				} catch(e) {             
				if(e.statusCode == 403) { // 403: Unauthorized - likely requires cookies, could require login
					// Do nothing
					//console.log("May require login. Nothing can be done.");
				} else if( e.code == "HPE_INVALID_HEADER_TOKEN") { 
					// Do nothing - we got a header by its malformed in some way
					//console.log("Malformed header");
				} else if(e.code == "UNABLE_TO_VERIFY_LEAF_SIGNATURE" && e.message.includes("unable to verify the first certificate")){
					//console.log("Puppeteer incoming");
					// use Puppeteer to confirm that it is actually broken and not just due to lacking certs
					(async () => {
						// Launch the browser and open a new blank page.
						const browser = await puppeteer.launch({
							//executablePath: '/usr/bin/google-chrome-stable',
							enableExtensions: true,
							headless: "new", // or "new" for newer Puppeteer versions
							ignoreHTTPSErrors: true,
							defaultViewport: null, // Use full screen instead of default
							args: [
								"--hide-scrollbars",
								"--disable-web-security",
								"--no-sandbox" // Often required for certain environments
							]
							});
						const page = await browser.newPage();
						// Navigate the page to a URL.
						//console.log("Checking cert failure webpage with Puppeteer: " + url);
						const puppeteerRequest = await page.goto(url, {waitUntil: 'load', timeout: 60000});
						const bodyText = await puppeteerRequest.text(); // Get raw HTML/text
						const ok = await puppeteerRequest.ok();
						if (!ok){
							//console.log("Still failed with Puppeteer");
							// Check status and set a better message
							if(puppeteerRequest.status == 400) { e.message = "400 - Bad Request."; }
							if(puppeteerRequest.status == 401) { e.message = "401 - Unauthorized (RFC 7235)."; }
							if(puppeteerRequest.status == 402) { e.message = "402 - Payment Required."; }
							if(puppeteerRequest.status == 404) { e.message = "404 - File Not Found."; }
							if(puppeteerRequest.status == 405) { e.message = "405 - Method Not Allowed."; }
							if(puppeteerRequest.status == 408) { e.message = "408 - Request Timeout."; }
							if(puppeteerRequest.status == 429) { e.message = "429 - Too Many Requests (RFC 6585)."; }
							if(puppeteerRequest.status == 503) { e.message = "503 - Service Temporarily unavailable"; }

							if(options.tabular) {
								console.log("%s\t%s\t%s\t%s\t%s", authority, pathname, protocol, url, "INVALID", puppeteerRequest.status + " - " + e.message);
							} else {
								if(needPathname && !wasLogged.includes(pathname)) { console.log(pathname); needPathname = false; wasLogged.push(pathname); }
									console.log("  INVALID: " + url); urlFailureCnt++;
									console.log("         : " + e.code + " - " + e.message);
									if(puppeteerRequest.bodyText) console.log(" RESPONSE: " + JSON.stringify(puppeteerRequest.bodyText, 3, null));
							}
							scanOK = false;
						} //else { console.log(url + " passed check with Puppeteer");}
						await browser.close();
					})().catch(err => {
						console.error(err);
						process.exit(1);
					});
				} else {
					// Some sites might not support HEAD request or have other constraints, try with GET
					//console.log("Head request did not work. Trying normal 'get'");
					response = await request('get', url, {response_timeout: 5000});
				}
			}
		} catch(e) {
			// Check status and set a better message
			if(e.statusCode == 400) { e.message = "400 - Bad Request."; }
			if(e.statusCode == 401) { e.message = "401 - Unauthorized (RFC 7235)."; }
			if(e.statusCode == 402) { e.message = "402 - Payment Required."; }
			if(e.statusCode == 404) { e.message = "404 - File Not Found."; }
			if(e.statusCode == 405) { e.message = "405 - Method Not Allowed."; }
			if(e.statusCode == 408) { e.message = "408 - Request Timeout."; }
			if(e.statusCode == 429) { e.message = "429 - Too Many Requests (RFC 6585)."; }
			if(e.statusCode == 503) { e.message = "503 - Service Temporarily unavailable"; }

			if(options.tabular) {
				console.log("%s\t%s\t%s\t%s\t%s", authority, pathname, protocol, url, "INVALID", e.code + " - " + e.message);
			} else {
				if(needPathname && !wasLogged.includes(pathname)) { console.log(pathname); needPathname = false; wasLogged.push(pathname); }
				console.log("  INVALID: " + url); urlFailureCnt++;
				console.log("         : " + e.code + " - " + e.message);
				if(response) {
				if(response.body) console.log(" RESPONSE: " + JSON.stringify(response.body, 3, null));
				}
			}
			scanOK = false;
		}
	}	else if(url.startsWith("ftp:") || url.startsWith("ftps:")) {	
			//console.log("Checking ftps link " + url)
			try {
				if(await ftpCheck(url) == null) {
					if(options.tabular) {
						console.log("%s\t%s\t%s\t%s\t%s", authority, pathname, protocol, url, "INVALID", "File Not Found");
					} else {
						if(needPathname && !wasLogged.includes(pathname)) { console.log(pathname); needPathname = false; wasLogged.push(pathname); }
						console.log("  INVALID: " + url); urlFailureCnt++;
						console.log("         : File not found.");	
					}
					scanOK = false;
				}
			} catch(e) {  // Some cases throw an error (i.e. time out)
				// Check status and set a better message
				e.name = e.code + ": " + e.name;
				if(e.code == 421) { e.name = "421 - Service not available. You may not be authorized to make the connection or max connections reached."; }
				if(e.code == 426) { e.name = "426 - Connection closed; transfer aborted."; }
				if(e.code == 530) { e.name = "530 - User not logged in."; }
				if(e.code == 550) { e.name = "550 - File unavailable, not found, not accessible."; }
				if(e.code == 552) { e.name = "552 - Requested file action aborted. Exceeded storage allocation."; }
				if(e.code == 553) { e.name = "553 - Requested action not taken. File name not allowed."; }
				
				if(options.tabular) {
					console.log("%s\t%s\t%s\t%s\t%s", authority, pathname, protocol, url, "INVALID", e.name);
				} else {
				if(needPathname && !wasLogged.includes(pathname)) { console.log(pathname); needPathname = false; wasLogged.push(pathname); }
					console.log("  INVALID: " + url); urlFailureCnt++;
					console.log("         : " + e.name);
				}
				scanOK = false;
			}
	}	else {	// Unsupported protocol
		if(options.tabular) {
			console.log("%s\t%s\t%s\t%s\t%s", authority, pathname, protocol, url, "INVALID", "Unsupported protocol");
		} else {
			if(needPathname && !wasLogged.includes(pathname)) { console.log(pathname); needPathname = false; wasLogged.push(pathname); }
			console.log("  INVALID: " + url); urlFailureCnt++;
			console.log("         : Unsupported protocol");	
		}
		scanOK = false;					
	}
	
	if ( (! options.errors) && scanOK) {
		if(options.tabular) {
			console.log('%s\t%s\t%s\t%s\t%s\t%s', authority, pathname, protocol, url, "OK", "");
		} else {
			if(needPathname) { console.log(pathname); needPathname = false; }
			console.log("      OK: " + url); 
		}
	}
};

/**
 *  @brief Find all nodes in a DOM that match a pattern.
 *  
 *  @param [in] dom Description for dom
 *  @param [in] pattern Description for pattern
 *  @param [in] list Description for list
 *  @return Return description
 *  
 *  @details More details
 */
function findAll(dom, pattern, seen, exclude, list) {
    if (!(seen instanceof Set)) {
	exclude = seen;
	seen = new Set();
    }

    if( ! dom ) return list;
    
    var fullList = (list === undefined ? [] : list);
    
    for(var name in dom) {
        if( exclude != null && name.match(exclude) ) continue;  // skip
		if( name.match(pattern) ) {
			if( Array.isArray(dom[name]) ) {
				for(var j = 0; j < dom[name].length; j++) {
					var item = dom[name][j];
					if( !seen.has(item) ) {
						fullList.push(item);
						seen.add(item);
					}
				}
			} else {
				if( !seen.has(dom[name]) ) {
					//console.log("dom[name] is " + dom[name])
					fullList.push(dom[name]);
					seen.add(dom[name]);
				}
			}
		}
        if( Array.isArray(dom[name]) ) {        // Check each element of an array
            var item = dom[name];
            for(var i = 0; i < item.length; i++) { findAll(item[i], pattern, seen, exclude, fullList); }
        }
        if( typeof dom[name] === 'object') {    // An item with children
            findAll(dom[name], pattern, seen, exclude, fullList);
        }
    }
    return fullList;
}
/** 
 * Perform a referential check on a file.
 *
 * File is parsed as XML and content with tags that end with "ID" are
 * checked. Tags with the name "PriorID" and "ResourceID" are not checked.
 *
**/
async function refcheckFile(pathname) {
	fileCnt++;
	//console.log("Pathname is " + pathname);

	try {
		// Check if file exists first
		if (fs.existsSync(pathname)) {
			var xmlDoc = fs.readFileSync(pathname, 'utf8');
			//console.log(xmlDoc);
		} else {
			console.error("File does not exist at:", pathname);
		}
	} catch (err) {
		console.error("Error reading file:", err);
	}

	//var xmlDoc = fs.readFileSync(pathname, 'utf8');
	//console.log(fs.statSync(pathname).size);
	//if (!xmlDoc) {console.log("readFileSync failed.")};
	var content = fastXmlParser.parse(xmlDoc);	// Check syntax
	var needPathname = !pathname;

	// Check Identifiers
	if(options.id) {
		var list = findAll(content, /.*ID$/, /^PriorID$|^ResourceID$/);
		for(let i = 0; i < list.length; i++) {
			idCnt++;
			var id = list[i];
			var path = id.replace("spase://", "");

			try {
				if(options.verbose) { console.log('Checking with: ' + options.service + path + ".xml"); }

				var response = await request('head', options.service + path + ".xml");
				if ( ! options.errors) { 
					if(options.tabular) {
						console.log("%s\t%s\t%s\t%s\t%s", options.authority, pathname, "ID", id, "OK", "");
					} else {
						console.log(pathname); needPathname = false; console.log("      OK: " + id); 
					}
				}
			} catch(e) {
				if(options.tabular) {
					console.log("%s\t%s\t%s\t%s\t%s", options.authority, pathname, "ID", id, "Invalid", e.message);
				} else {
					if(needPathname) { console.log(pathname); needPathname = false; }
					console.log(" INVALID: " + id);
					console.log("    FILE: " + pathname);
					console.log("        : " + e.message);
				}
				idFailureCnt++;
			}
		}
	}
	
	// Check URL
	if(options.url) {
		var seen = new Set();
		//if (!content) {console.log("XML not parsed correctly.")};
		var urlList = findAll(content, /^URL$/, seen);
		var doiList = findAll(content, /^DOI$/, seen);
		//console.log("Found all URLs")

		// Merge URL and DOI list.
		var list = [].concat(urlList, doiList);
		//console.log("URL_list is " + list.length + " long")
	
		for(let i = 0; i < list.length; i++) {
			urlCheck(options.authority, pathname, list[i]);
		}
		//console.log("Finished checking URLs")
	}	
}


// A reusable delay function
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}


// An asynchronous function to use the delay
async function sleep() {
  await delay(1000); // Pauses the function here for 1 second
}


/**
 * Program entry point
**/
var main = function(args)
{
	// If no files or options show help
	if (args.length == 0 && ! options.file) {
		yargs.showHelp();
		return;
	}

	var includeFiles = new RegExp(options.ext.replace(/\./g, '\\.') + '$');	// literal dot (.) and ends with extension
	var includeFolders = /(^[.]$|^[^.])/; //  ignore folders starting with ., except for '.' (current directory)
	
	var root = args[0];

	// Check options
	if( ! options.id && ! options.url && ! options.file) {
		console.log("You must specify what to check, either or both of '-i' (identifier) or '-u' (URL), or '-f' (file).");
		return;
	}
	
	// If tabular output write header
	if(options.tabular && ! options.bare) { // Print header
		console.log("Authority\tPath\tProtocol\tReference\tStatus\tNote");
	}
	if(options.file) { // Recheck lines in a file
		const liner = new lineByLine(options.file);

		let first = true;
		let  parts = [];
		let line = "";
		let lineCnt = 0;
		
		while ((line = liner.next())) {
			lineCnt++;
			if(first) { first = false; continue; } // First line is header
			parts = line.toString().split("\t", 6);
			if(parts.length < 5) {
				console.log("Invalid line in file at line " + lineCnt);
			} else {
				sleep();
				console.log("Calling urlCheck with url as " + parts[3]);
				urlCheck(parts[0], parts[1], parts[3]);
			}
		}

	} else {
		if(fs.statSync(root).isDirectory()) {	// Walk the tree
			try {
				walk(root, { filterFolders: includeFolders, filterFiles: includeFiles, recurse: options.recurse }, async function(params, cb) {
					if( ! params.directory ) {
						var pathname = path.join(root, params.path);
						if(options.verbose) console.log(pathname);
						await refcheckFile(pathname);
					}
					cb();
				}).then(function() {
					if( ! options.tabular) {
						console.log(" SUMMARY: scanned : " + fileCnt + " files(s); " + idCnt + " ID(s); " + urlCnt + " URL(s)");
						console.log(" SUMMARY: failures:             " + idFailureCnt + " ID(s); " + urlFailureCnt + " URL(s)");
					}
				});
			} catch(e) {
				console.log("Reason: " + e.message);
			}
		} else {	// Single file
			console.log(root);
			// console.log("Calling refcheckFile")
			refcheckFile(root);
		}
	}
	
};

main(args);
