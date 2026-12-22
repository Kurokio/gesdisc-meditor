# convert ResourceID into landing page URL and then run link checker to determine if
#   there is a landing page for the record yet in any other SPASE repo (thereby being a duplicate)
import json, requests
from lxml import etree
import xml.etree.ElementTree as ET

def main(record:str, raiseError:bool=False) -> tuple[bool, str]:
    # consider pulling list of namingAuths routinely to keep it updated at a set cadence?
    # gather all possible SPASE naming authorities minus majorNamingAuths below
    with open("naming_auths.json", "r", encoding="utf-8") as f:
        namingAuths = json.load(f)

    namingAuths = namingAuths["naming_auths"].keys()
    majorNamingAuths = ["SMWG", "NASA", "ESA-NASA", "GBO"]

    # extract ResourceID from given SPASE record
    parser = etree.XMLParser(remove_blank_text=True, remove_comments=True)
    # Define the namespace URI
    NAMESPACE_URI = "http://www.spase-group.org/data/schema"
    # Register the namespace with a desired prefix
    ET.register_namespace("", NAMESPACE_URI)

    tree = ET.parse(record, parser)
    root = tree.getroot()

    validRoots = ["NumericalData", "DisplayData", "Observatory", "Instrument",
                    "NumericalOutput", "DisplayOutput", "Annotation", "Repository",
                    "Catalog", "Collection", "Document", "Service", "Person"]
    for elt in root.iter(tag=etree.Element):
        for validRoot in validRoots:
            if (elt.tag.endswith(validRoot)):
                desiredRoot = elt
    namespaces = {"spase": "http://www.spase-group.org/data/schema"}
    desired_tag = desiredRoot.tag.split("}")
    spase_location = ".//spase:" + f"{desired_tag[1]}/spase:ResourceID"
    ResourceID = tree.find(spase_location, namespaces=namespaces)
    #print(type(ResourceID))
    # form possible landingPageURLs
    *_, after = ResourceID.text.partition("spase://")
    currentNA, _, ambiguousRID = after.partition("/")
    # check each SPASE repo for duplicate SPASE record
    #print(f"Checking for duplicate SPASE record with ResourceID {ambiguousRID}")
    # if flag to only check critical repos is True
    if raiseError:
        auths = majorNamingAuths
        print("Only checking critical repos")
    else:
        print("Checking non-critical repos")
        auths = namingAuths
    for na in auths:
        if na != currentNA:
            #print(f"Checking {na} repo for dupe.")
            landingPageURL = f"https://spase-metadata.org/{na}/{ambiguousRID}"
            try:
                # Use a timeout to prevent the script from hanging indefinitely
                response = requests.get(landingPageURL, timeout=5)

                # response.ok returns True if the status code is less than 400
                if response.ok:
                    print(f"Duplicate SPASE record found: {landingPageURL}. Please contact this naming authority for assistance.")
                    return landingPageURL
                else:
                    continue

            except requests.exceptions.RequestException as e:
                # Catches connection errors, timeouts, or invalid URLs
                #print(f"An error occurred while connecting to {landingPageURL}: {e}")
                continue
    # dupe not found
    return None


# allow calls from the command line
if __name__ == "__main__":
    from sys import argv

    if len(argv) == 1:
        print(help(main))
    else:
        if len(argv) == 2 and argv[1] == "--help":
            print(help(main))
        elif len(argv) == 2:
            if "\\" in str(argv[1]):
                argv[1] = argv[1].replace("\\", "/")
            main(argv[1])
        # if arg for raiseErrors is provided
        elif len(argv) == 3:
            if "\\" in str(argv[1]):
                argv[1] = argv[1].replace("\\", "/")
            print("Arg for raiseErrors was provided")
            main(argv[1], (argv[2] == "True"))
        else:
            print("Incorrect number of arguments provided. Run with '--help' for additional info.")