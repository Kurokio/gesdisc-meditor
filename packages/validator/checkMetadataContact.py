from pymongo import MongoClient
import json

"""def getSubmitterName(username:str):
    # Use port 27018 because that is your mapped host port
    client = MongoClient("mongodb://127.0.0.1:27018/")

    # Test the connection
    db = client["meditor"] 
    #print(client.list_database_names())

    # Access collection named 'users'
    collection = db["Users"]

    # Query the container's database
    # Define the aggregation pipeline
    pipeline = [
        {
            # filters collection down to only the given user
            "$match": {
                "id": username
            }
        },
        {
            # sorts based on most recent version of that user doc
            "$sort": {
                "x-meditor.modifiedOn": -1
            }
        },
        {
            # further filter it down to only that most recent user doc
            "$group": {
                "_id": "$id",
                "latestDoc": {
                    "$first": "$$ROOT"
                }
            }
        },
        {
            # return the name for that user
            "$project": {
                "latestDoc.name": 1
            }
        }
    ]

    # Execute the pipeline
    # collection.aggregate() returns a command cursor you can iterate over
    results = collection.aggregate(pipeline)

    # extract the name of the submitter
    #print("Query Results:")
    for doc in results:
        #print(doc)
        name = doc["latestDoc"]["name"]
    return name

def getMetadataContact(record:str):
    # extract MetadataContact PersonID from given SPASE record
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
    # determine if MetadataContact even exists
    desired_tag = desiredRoot.tag.split("}")
    spase_location = ".//spase:" + f"{desired_tag[1]}/spase:ResourceHeader/spase:Contact/spase:Role"
    roleElts = tree.findall(spase_location, namespaces=namespaces)
    roles = []
    for role in roleElts:
        #print(str(role.text))
        roles.append(role.text)
    # extract PersonID with that role if so
    contacts = {}
    metadataContacts = []
    if "MetadataContact" in roles:
        for child in desiredRoot.iter(tag=etree.Element):
            if child.tag.endswith("ResourceHeader"):
                targetChild = child
                for child in targetChild:
                    if child.tag.endswith("Contact"):
                        targetChild = child
                        for child in targetChild:
                            if child.tag.endswith("PersonID"):
                                person = child.text.strip()
                                if person not in contacts.keys():
                                    contacts[person] = []
                            elif child.tag.endswith("Role"):
                                role = child.text.strip()
                                if role not in contacts[person]:
                                    if len(contacts[person]) != 0:
                                        contacts[person].append(role)
                                    else:
                                        contacts[person] = [role]
    # return the correct name
    if contacts != {}:
        for k, v in contacts.items():
            if "MetadataContact" in v:
                # values look like 'spase://SMWG/Person/Stephen.A.Fuselier'
                # only return name part
                *_, name = k.partition("Person/")
                #print(f"Returning {name}")
                metadataContacts.append(name)
    else:
        metadataContacts = None
    return metadataContacts

def main(submitter:str, record:str):
    # attempt to find a match between the submitter and the MetadataContact in the record

    # get submitter's name
    name = getSubmitterName(submitter)

    # get MetadataContact (if any) in submitted record
    MetadataContact = getMetadataContact(record)

    # interpret MetadataContact ResourceID to determine match
    if MetadataContact is not None:
        #print("MetadataContact(s) were found")
        # MetadataContact looks like 'Stephen.A.Fuselier'
        name_parts = name.split(' ')
        name_parts = dict.fromkeys(name_parts, False)
        # match = first and last name listed in PersonID with MetadataContact role
        for contact in MetadataContact:
            for part in name_parts.keys():
                if part in contact:
                    name_parts[part] = True
        # initial check yields no match
        if False in name_parts.values():
            # see if they are part of the general SMWT email list
            file_path = Path(__file__).resolve().parent / ".env"
            #print(str(file_path))
            # pull SMWT General Email member names from .env file
            if file_path.is_file():
                load_dotenv()
                smwt = os.getenv('SMWT_List')
                # submitter is part of SMWT but is not listed as MetadataContact
                if name in smwt:
                    # Send to SMWT General Email
                    print("Submitter is not listed as a MetadataContact, but is part of SMWT")
                    # TODO: need to create user with this email so notification can get sent out
                    return "smwt-working-group@lists.nasa.gov"
                # if no match, send an email to the listed Metadata Contact to review the submission
                else:
                    print("Submitter is not listed as a MetadataContact")
                    # remove middle initial if present for convenience
                    for contact in MetadataContact:
                        if contact.count('.') == 2:
                            parts = contact.split(".", 2)
                            contact = f"{parts[0]} {parts[2]}"
                    return MetadataContact
        # if it is a match, send email to ???
        else:
            print("Submitter is listed as a MetadataContact")
    # Notify SPASE Curation Manager that MetadataContact needs to be assigned
    else:
        return "Tressa.Kasulke"""

def main(record: dict) -> str | None:
    """Searches in provided SPASE JSON for the SMWT MetadataContact. Any MetadataContacts found
    which are not SMWT are replaced with it. Otherwise, if no MetadataContacts are found, SMWT is added
    as one.
    
    :param record: The SPASE JSON you wish to have the MetadataContact fixed for."""

    #print(str(record))
    if record.get("SPASE_ID") is None:
        raise ValueError("Provided record does not have a SPASE_ID")
    else:
        spase_id = record.get("SPASE_ID")
        print(f"SPASE_ID: {spase_id}")
        # get ResourceType from SPASE_ID
        *_, resource_type = spase_id.partition("spase://")
        *_, resource_type = resource_type.partition("/")
        resource_type, _, _, = resource_type.partition("/")
        # check for MetadataContacts
        if record.get("Spase").get(resource_type).get("ResourceHeader") is not None:
            if record.get("Spase").get(resource_type).get("ResourceHeader").get("Contact") is not None:
                contacts = record.get("Spase").get(resource_type).get("ResourceHeader").get("Contact")
                metadataContacts = False
                SMWT = False
                deleteList = []
                for contact in contacts:
                    if contact.get("Role") == "MetadataContact":
                        metadataContacts = True
                        print(f"Found MetadataContact: {contact.get('PersonID')}")
                        # check if it is SMWT, replace if not
                        if contact.get("PersonID") != "spase://SMWG/Person/SMWT":
                            if SMWT is False:
                                print(f"MetadataContact is not SMWT, replacing with SMWT")
                                contact["PersonID"] = "spase://SMWG/Person/SMWT"
                                SMWT = True
                            # if already have SMWT, remove the other MetadataContact
                            else:
                                print(f"MetadataContact is not SMWT, removing it")
                                deleteList.append(contact)
                        else:
                            print(f"MetadataContact is already SMWT")
                # if extra MetadataContacts were found, remove them
                if deleteList:
                    for contact in deleteList:
                        contacts.remove(contact)
                # if no MetadataContacts were found, add SMWT
                if metadataContacts is False:
                    print(f"No MetadataContacts found, adding SMWT")
                    new_contact = {
                        "PersonID": "spase://SMWG/Person/SMWT",
                        "Role": "MetadataContact"
                    }
                    record["Spase"][resource_type]["ResourceHeader"]["Contact"] = [new_contact]
                return json.dumps(record)
        # record is ResourceType with no ResourceHeader -- skip
        else:
            print(f"Record is {resource_type} with no ResourceHeader -- skipping")
            return None


# allow CL input
if __name__ == "__main__":
    from sys import argv

    # example command: `venv/bin/python checkMetadataContact.py submittedRecord.json`
    if len(argv)==2 and argv[1]=='--help':
        print(help(main))
    # most likely outcome (basic command)
    elif len(argv)== 2:
        #print(f"arg1 is {argv[1]}")
        record = json.loads(argv[1])
        updatedJSON = main(record)
        #with open('data.xml', 'w') as f:
        #    f.write(cleaned_content)
    else:
        print("Incorrect arguments given. Try again")
        print(help(main))

#toBeNotified = main("zboquet", "/home/zboquet/gesdisc-meditor/packages/validator/orderedCleanXML.xml")
#print(toBeNotified)