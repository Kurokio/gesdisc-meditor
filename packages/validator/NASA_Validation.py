from datetime import datetime, timedelta
from lxml import etree
import xml.etree.ElementTree as ET
import lxml

def ensureRevisionsCorrect(desiredRoot: etree.ElementTree) -> bool:
    # get existing ReleaseDate from ResourceHeader
    for child in desiredRoot.iter(tag=etree.Element):
        if child.tag.endswith("ResourceHeader"):
            RH_Child = child
            for child in RH_Child:
                try:
                    if child.tag.endswith("ReleaseDate"):
                        currentRelease = child.text
                except AttributeError as err:
                    continue
    # create datetime obj from currentRelease so can compare with other times
    currentReleaseCleaned = currentRelease.replace("T", " ").replace("Z", "")
    if '.' in currentReleaseCleaned:
        currentRelease_dt = datetime.strptime(currentReleaseCleaned, "%Y-%m-%d %H:%M:%S.%f")
    else:
        currentRelease_dt = datetime.strptime(currentReleaseCleaned, "%Y-%m-%d %H:%M:%S")
    # allow 1 second buffer for longer/bigger edits
    currentRelease_dt_plus1Sec = currentRelease_dt + timedelta(seconds=1)
    found = False
    RevisionHistory = []

    # check to see if RevisionHistory container is already present
    childrenElts = list(RH_Child)
    #print(childrenElts)
    for child in RH_Child.iter(tag=etree.Element):
        try:
            if child.tag.endswith("RevisionHistory"):
                found = True
                RevH_Child = child
        except AttributeError as err:
            continue
    if found:
        # get all dates in RevHistory
        for child in RevH_Child:
            REChild = child
            for child in REChild:
                if child.tag.endswith("ReleaseDate"):
                    date, sep, time = child.text.partition("T")
                    if "Z" in child.text:
                        time = time.replace("Z", "")
                    dt_string = date + " " + time
                    try:
                        if "." in child.text:
                            dt_obj = datetime.strptime(dt_string,
                                                "%Y-%m-%d %H:%M:%S.%f")
                        else:
                            dt_obj = datetime.strptime(dt_string,
                                                    "%Y-%m-%d %H:%M:%S")
                    # catch error when RevisionHistory is not formatted w time
                    except ValueError as err:
                        dt_obj = datetime.strptime(dt_string.strip(),
                                                "%Y-%m-%d").date()
                    finally:
                        RevisionHistory.append(dt_obj)

        # make sure currentRelease is last in RevHistory
        #print(str(RevisionHistory))
        #print(currentRelease_dt)
        if (currentRelease_dt != RevisionHistory[-1]) and (currentRelease_dt_plus1Sec != RevisionHistory[-1]):
            return False
    return True

def ensureRightsList(desiredRoot: etree.ElementTree, metadata: etree.ElementTree) -> list:
    accessInfosMissingRights = []
    # find out if record has a NASA Repository listed in AccessInformation
    for child in desiredRoot.iter(tag=etree.Element):
        rightsListPresent = False
        NASA_or_SDAC = False
        if child.tag.endswith("AccessInformation"):
            targetChild = child
            #print(f"RepositoryID: {targetChild[0].text}")
            # any NASA Repository (+SDAC) == 'NASA' or 'SDAC' in RepositoryID
            if ("spase://SMWG/Repository/NASA" in targetChild[0].text) or ("spase://SMWG/Repository/SDAC" in targetChild[0].text):
                NASA_or_SDAC = True
                # check if RightsList is present in AccessInformation
                for child in targetChild.iter(tag=etree.Element):
                    if child.tag.endswith("RightsList"):
                        rightsListPresent = True
                        #print("RightsList is present in AccessInformation")
                        break
            if (not rightsListPresent) and (NASA_or_SDAC):
                accessInfosMissingRights.append(targetChild[0].text)
    return accessInfosMissingRights

def main(record:str):
    parser = etree.XMLParser(remove_blank_text=True, remove_comments=True)
    # Define the namespace URI
    NAMESPACE_URI = "http://www.spase-group.org/data/schema"
    # Register the namespace with a desired prefix
    ET.register_namespace("", NAMESPACE_URI)

    #tree = etree.parse(record, parser)
    tree = ET.parse(record, parser)
    root = tree.getroot()
    #print(root)

    # find element in tree to iterate over
    validRoots = ["NumericalData", "DisplayData", "Observatory", "Instrument",
                    "NumericalOutput", "DisplayOutput", "Annotation", "Repository",
                    "Catalog", "Collection", "Document", "Service", "Person"]
    for elt in root.iter(tag=etree.Element):
        for validRoot in validRoots:
            if (elt.tag.endswith(validRoot)):
                desiredRoot = elt
    #print(desiredRoot)
    revisionsCorrect = ensureRevisionsCorrect(desiredRoot)
    accessInfosMissingRights = ensureRightsList(desiredRoot, tree)
    if not revisionsCorrect:
        print("Current ReleaseDate is not the last entry in RevisionHistory. Please correct this.")
    if len(accessInfosMissingRights) > 0:
        print(f"One or more AccessInformation container(s) has a NASA Repository listed. Please add a RightsList to those with Repository IDs: {', '.join(accessInfosMissingRights)}.")

# allow CL input
if __name__ == "__main__":
    from sys import argv

    # example command: `venv/bin/python NASA_Validation.py /usr/src/app/initialXML.xml`
    main(argv[1])